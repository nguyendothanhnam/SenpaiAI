"""Order independent lookup. This does not grade writing or collect training labels."""
from functools import lru_cache
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from ..models import schemas
from .kanji_dictionary_service import kanji_dictionary_service
from .kanji_stroke_geometry import normalize, assignment
from .kanji_writing_templates import templates


def silhouette(strokes):
    image = Image.new('L', (64, 64))
    draw = ImageDraw.Draw(image)
    for stroke in strokes:
        draw.line([(round(6+x*51), round(6+y*51)) for x,y in stroke], fill=255, width=3)
    return np.asarray(image.filter(ImageFilter.MaxFilter(3))) > 0


@lru_cache(maxsize=1)
def bank():
    return {key: {**item, 'mask':silhouette(item['normalized']), 'array':np.asarray(item['normalized'])}
            for key,item in templates().items()}


def geometry_score(strokes, reference):
    a = np.asarray(strokes)[:,None,:,:]
    b = reference[None,:,:,:]
    forward = np.linalg.norm(a-b,axis=-1).mean(axis=-1)
    reverse = np.linalg.norm(a-b[:,:,::-1,:],axis=-1).mean(axis=-1)
    costs = np.minimum(forward,reverse)
    size = max(costs.shape)
    padded = np.full((size,size), .45)
    padded[:costs.shape[0],:costs.shape[1]] = costs
    pairs = assignment(padded.tolist())
    return math.exp(-5*sum(padded[i,j] for i,j in enumerate(pairs))/size)


def recognize_lookup(payload, raw_predictions):
    entries,_ = kanji_dictionary_service.list_entries(jlpt=payload.jlpt_level,limit=10000,
        stroke_count=payload.expected_strokes)
    eligible = {entry['kanji']:entry for entry in entries}
    cnn = {row['kanji']:float(row.get('confidence',0)) for row in raw_predictions if row['kanji'] in eligible}
    raw = [[(p.x,p.y) for p in stroke] for stroke in (payload.strokes or []) if len(stroke)>1]
    # Bound matching work and reject non-finite/degenerate coordinates.
    if len(raw)>50 or any(len(s)>4096 for s in raw) or any(not math.isfinite(v) for s in raw for p in s for v in p):
        return schemas.KanjiRecognitionResponse(success=False,predictions=[],engine='lookup-hybrid-v1',message='invalid_strokes')
    normalized = normalize(raw) if raw else []
    if normalized and max(np.ptp(np.asarray([p for s in raw for p in s]),axis=0)) < 1e-6:
        normalized = []
    ranked = []
    if normalized:
        mask = silhouette(normalized)
        coarse = []
        for key,item in bank().items():
            if key not in eligible:continue
            dice = 2*np.logical_and(mask,item['mask']).sum()/max(1,mask.sum()+item['mask'].sum())
            count = math.exp(-abs(len(raw)-len(item['normalized']))*.7)
            coarse.append((.8*dice+.2*count,key,float(dice),count))
        coarse.sort(reverse=True)
        shortlist = {row[1] for row in coarse[:32]} | set(cnn)
        for _,key,dice,count in coarse:
            if key not in shortlist:continue
            geometry = geometry_score(normalized,bank()[key]['array'])
            score = .15*cnn.get(key,0)+.55*geometry+.25*dice+.05*count
            ranked.append((score,key,geometry))
    else:
        ranked = [(value,key,None) for key,value in cnn.items()]
    ranked.sort(reverse=True)
    predictions = []
    for score,key,geometry in ranked[:8]:
        entry = eligible[key]
        predictions.append(schemas.KanjiRecognitionPrediction(kanji=key,confidence=round(min(.99,score),4),
            meaning=entry.get('meaning_vi') or entry.get('meaning',''),onyomi=entry['onyomi'],kunyomi=entry['kunyomi'],
            jlpt=entry['jlpt'],stroke_count=entry.get('stroke_count'),strokes=entry.get('stroke_count'),
            model_confidence=cnn.get(key),geometry_score=geometry))
    return schemas.KanjiRecognitionResponse(success=bool(predictions),predictions=predictions,
        engine='lookup-hybrid-v1' if normalized else 'lookup-cnn-v1',low_confidence=not predictions or predictions[0].confidence<.65,
        message=None if predictions else 'no_candidates')
