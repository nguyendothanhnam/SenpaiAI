"""Rebuild the committed Vietnamese grammar translation asset offline.

Preparation tool only: transformers==4.40.2, ctranslate2==4.9.2,
sentencepiece and sacremoses in isolated --tools directories (not app requirements).
Use a locally prepared Helsinki-NLP/opus-mt-en-vi model at the pinned revision
in output metadata. No URLs are fetched. Only model usage metadata may be written to the DB.
Curated overrides live separately and survive rebuilding this generated file.
"""
import sys,os,json,re,time
from pathlib import Path
ROOT=Path(__file__).resolve().parents[2];sys.path.insert(0,str(ROOT/'backend'))
from app.services.bundled_grammar import load_catalog
from app.services.ai_gateway import gateway
from app.services.ai_usage import system_usage
catalog=load_catalog()
import argparse
parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument('--model',type=Path,required=True,help='Local CTranslate2 int8 model directory')
parser.add_argument('--tokenizer',type=Path,required=True,help='Local Marian tokenizer directory')
parser.add_argument('--tools',type=Path,action='append',default=[],help='Optional isolated Python package directory')
args=parser.parse_args()
sys.path[:0]=[str(value.resolve()) for value in args.tools]
os.environ['HF_HOME']=str(ROOT/'tmp/huggingface')
from transformers import MarianTokenizer
import ctranslate2
model=args.tokenizer
tok=MarianTokenizer.from_pretrained(str(model),local_files_only=True)
ct=ctranslate2.Translator(str(args.model),device='cpu',compute_type='int8',intra_threads=8)
# Segment at paragraph/sentence boundaries. Keep Japanese source strings verbatim.
japanese=re.compile(r'([\u3000-\u30ff\u3400-\u9fff\uff00-\uffef]+)')
def parts(text):
 for paragraph in re.split(r'(\n+)',text):
  for part in [piece for run in japanese.split(paragraph) for piece in re.split(r'(?<=[.!?])(\s+)(?=[A-Z])',run)]:
   if not re.search('[A-Za-z]{2}',part) or japanese.fullmatch(part): yield (False,part);continue
   # Inputs bounded well below the model's token limit; punctuation/whitespace is retained.
   for chunk in re.findall(r'.{1,350}(?:\s+|$)|\S+',part):
    prefix=chunk[:len(chunk)-len(chunk.lstrip())];suffix=chunk[len(chunk.rstrip()):]
    if chunk.strip():yield (True,(prefix,chunk.strip(),suffix))
    else:yield(False,chunk)
texts=set()
for row in catalog:
 for key in ['meaning','formation','usage_notes']:
  if row.get(key):texts.add(row[key])
 for key in ['common_errors','comparisons']:texts.update(row.get(key,[]))
 texts.update(ex['en'] for ex in row['examples'] if ex.get('en'))
segments={text:list(parts(text)) for text in sorted(texts)}
phrases=sorted({part[1] for values in segments.values() for enabled,part in values if enabled})
progress=ROOT/'tmp/grammar-vi-phrases.json'
translations=json.loads(progress.read_text(encoding='utf-8')) if progress.exists() else {}
pending=[phrase for phrase in phrases if phrase not in translations]
start=time.perf_counter()
with system_usage("build_grammar_vi"):
 for offset in range(0,len(pending),48):
  batch=pending[offset:offset+48]
  tokens=[tok.convert_ids_to_tokens(tok.encode('>>vie<< '+s)) for s in batch]
  with gateway.observe("ctranslate2", "Helsinki-NLP/opus-mt-en-vi", batch) as usage:
   result=ct.translate_batch(tokens,beam_size=4,max_decoding_length=384,max_batch_size=48)
   usage.input_tokens=sum(map(len,tokens))
   usage.output_tokens=sum(len(item.hypotheses[0]) for item in result)
  for text,response in zip(batch,result):translations[text]=tok.decode(tok.convert_tokens_to_ids(response.hypotheses[0]),skip_special_tokens=True)
  progress.write_text(json.dumps(translations,ensure_ascii=False),encoding='utf-8')
  print(f'{offset+len(batch)}/{len(pending)} remaining phrases; {time.perf_counter()-start:.1f}s',flush=True)
output={text:''.join((part[0]+translations[part[1]]+part[2]) if enabled else part for enabled,part in values) for text,values in segments.items()}
# Grammar notation is translated deterministically, never guessed by MT.
terms=json.loads((ROOT/'backend/app/data/grammar_vi_terms.json').read_text(encoding='utf-8'))
term_pattern=re.compile(r'(?<![A-Za-z])('+'|'.join(re.escape(v) for v in sorted(terms,key=len,reverse=True))+r')(?![A-Za-z])',re.I)
for row in catalog:
 source=row['formation']
 output[source]=term_pattern.sub(lambda m:terms[m.group(0).lower()],source)
metadata={'schema_version':1,'model':'Helsinki-NLP/opus-mt-en-vi','model_revision':'989c9fb9ec63987901022baf0182dcec3e149be6','method':'offline sentence-level machine translation; deterministic grammar terminology; Japanese source preserved','license':'CC BY-SA 4.0','translations':output}
path=ROOT/'backend/app/data/grammar_vi.json';path.write_text(json.dumps(metadata,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
print(f'Wrote {len(output)} translations to {path}',flush=True)
