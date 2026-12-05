"""Read-only comparison on configured content. Does not create tasks or history."""
import sys,json,random
from pathlib import Path
from collections import Counter
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from sqlalchemy import create_engine,text
from sqlalchemy.orm import Session
from app.core.config import settings
from app.models.database import User
from app.services import daily_task_service as service
from app.services.exercise_selection import Candidate,choose_candidates


def main():
    engine=create_engine(settings.database_url,connect_args={'connect_timeout':3} if settings.database_url.startswith('postgres') else {})
    report={'source':'configured database and bundled minigame words; read-only simulation, no tasks persisted','levels':{}}
    with engine.connect() as conn:
        if engine.dialect.name=='postgresql':
            conn.execute(text('SET TRANSACTION READ ONLY'));conn.execute(text('SET statement_timeout = 30000'))
        db=Session(bind=conn,autoflush=False)
        user=db.query(User).order_by(User.id).first()
        if not user:raise RuntimeError('A user is required to check ownership')
        from app.services.daily_listening import listening_candidates
        builders={'grammar':service._grammar_candidates,'kanji':service._kanji_candidates,'vocab':service._vocab_candidates,'flashcard':service._flashcard_candidates,'listening':listening_candidates}
        pool=[];counts={}
        for level in ('N5','N4','N3','N2','N1'):
            counts[level]={}
            for name,builder in builders.items():
                random.seed(1234)
                rows=builder(db,user.id,level,set());counts[level][name]=len(rows)
                for row in rows:
                    payload=row.get('payload',{})
                    content=row.get('selection_content') or payload.get('prompt')
                    pool.append(Candidate('vocab' if name=='flashcard' else name,str(row['source_id']),level,name,row['question_type'],content,category=name,value=row))
        report['eligible']=counts
        # Previous policy ranked level before the category quota.
        source=Path(service.__file__).with_name('exercise_selection.py').read_text(encoding='utf8')
        source=source.replace('return (coverage, *rest) if distribution else (*rest[:3], coverage, *rest[3:])','return (*rest[:3], coverage, *rest[3:])')
        namespace={'__name__':'app.services._daily_audit_selection','__package__':'app.services'}
        import types
        module=types.ModuleType(namespace['__name__']);module.__dict__.update(namespace);sys.modules[module.__name__]=module;exec(compile(source,'<previous-selection>','exec'),module.__dict__)
        old_pool=[item for item in pool if item.category!='listening' and not str(item.source_id).startswith('minigame:')]
        for level in ('N5','N4','N3','N2','N1'):
            before=module.choose_candidates(old_pool,[],level,10,distribution=service.DAILY_ITEM_DISTRIBUTION,rng=random.Random(42))
            after=choose_candidates(pool,[],level,10,distribution=service.daily_distribution(),rng=random.Random(42))
            report['levels'][level]={'before':dict(Counter(item.category for item in before.items)),'after':dict(Counter(item.category for item in after.items)), 'after_count':len(after.items)}
        db.close();conn.rollback()
    print(json.dumps(report,ensure_ascii=False,indent=2))

if __name__=='__main__':main()
