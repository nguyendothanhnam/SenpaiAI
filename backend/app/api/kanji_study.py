"""Explicit, account-owned Kanji study completion; reading a lesson never marks it."""
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy.orm import Session
from ..core.auth import get_current_active_user
from ..core.database import get_db
from ..models.database import User, UserKanjiStudyProgress
from ..services.kanji_dictionary_service import kanji_dictionary_service

router = APIRouter(prefix='/kanji-study/progress', tags=['kanji study'])


def public(row):
    return {'character':row.character,'level':row.level,'method':row.method,'reviewed_at':row.reviewed_at}


@router.get('')
def progress(user:User=Depends(get_current_active_user),db:Session=Depends(get_db)):
    rows=db.query(UserKanjiStudyProgress).filter_by(user_id=user.id).order_by(UserKanjiStudyProgress.character).all()
    return {'items':[public(row) for row in rows],'total':len(rows)}


class ReviewRequest(BaseModel):
    method:Literal['review','quiz']='review'


@router.put('/{character}')
def review(character:str,body:ReviewRequest,user:User=Depends(get_current_active_user),db:Session=Depends(get_db)):
    entry=kanji_dictionary_service.get_entry(character) if len(character)==1 else None
    if not entry:
        raise HTTPException(404,'kanji_study_not_found')
    # Serialize duplicate taps/two devices; never replace an already confirmed record.
    db.query(User.id).filter(User.id==user.id).with_for_update().one()
    row=db.get(UserKanjiStudyProgress,(user.id,character))
    if row is None:
        row=UserKanjiStudyProgress(user_id=user.id,character=character,level=entry['jlpt'],method=body.method)
        db.add(row)
    db.commit()
    return public(row)
