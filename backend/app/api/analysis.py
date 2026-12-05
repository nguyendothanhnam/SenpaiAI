from fastapi import APIRouter, Depends, HTTPException, status
import re
from sqlalchemy.orm import Session

from ..core.database import get_db
from ..core.auth import get_current_active_user
from ..models.database import User
from ..models.schemas import (
    GrammarAnalysisRequest,
    GrammarAnalysisResponse,
    GrammarTranslationReportRequest,
    TranslationRequest,
    TranslationResponse,
    ErrorResponse
)
from ..services.llm_service import japanese_service

router = APIRouter(prefix="/analysis", tags=["analysis"])

@router.post('/grammar/report',status_code=201)
def report_translation(payload: GrammarTranslationReportRequest,
                       current_user: User=Depends(get_current_active_user),db: Session=Depends(get_db)):
    from ..models.database import GrammarTranslationReport
    if db.query(GrammarTranslationReport).filter_by(user_id=current_user.id).count()>=100:
        raise HTTPException(429,'grammar_report_limit')
    row=GrammarTranslationReport(user_id=current_user.id,**payload.model_dump());db.add(row);db.commit();db.refresh(row)
    return {'id':row.id,'status':'recorded'}

@router.post("/grammar", response_model=GrammarAnalysisResponse)
async def analyze_grammar(
    request: GrammarAnalysisRequest,
    current_user: User = Depends(get_current_active_user)
):
    """Analyze Japanese grammar in the given text."""
    
    try:
        text = request.text.strip()
        if not text or not re.search(r'[\u3040-\u30ff\u3400-\u9fff]', text):
            raise HTTPException(status_code=422, detail='grammar_japanese_required')
        language = request.response_language or current_user.ui_language or 'vi'
        analysis_result = await japanese_service.analyze_grammar(text,response_language=language,stage=request.stage)
        leading=len(request.text)-len(request.text.lstrip())
        vocabulary=[{**word,**({'start':word['start']+leading,'end':word['end']+leading} if 'start'in word and 'end'in word else {})}
                    for word in analysis_result.get('vocabulary',[])]

        
        return GrammarAnalysisResponse(
            text=request.text,
            analysis_status=analysis_result.get('analysis_status', 'complete'),
            analysis_note=analysis_result.get('analysis_note'),
            analysis_source=analysis_result.get('analysis_source'),
            ai_status=analysis_result.get('ai_status'),
            difficulty_details=analysis_result.get('difficulty_details'),
            translation_check=analysis_result.get('translation_check'),
            timings_ms=analysis_result.get('timings_ms',{}),
            jlpt_level=analysis_result.get("jlpt_level", "N3"),
            sentence_meaning=analysis_result.get("sentence_meaning"),
            vocabulary=vocabulary,
            grammar_patterns=analysis_result.get("grammar_patterns", []),
            grammar_points=analysis_result.get("grammar_points", []),
            translation=analysis_result.get("translation"),
            difficulty_score=analysis_result.get("difficulty_score", 5.0),
            suggestions=analysis_result.get("suggestions", [])
        )
        
    except HTTPException:
        raise
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail='grammar_analysis_failed') from exc
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error analyzing grammar: {str(e)}"
        )

@router.post("/translate", response_model=TranslationResponse)
async def translate_text(
    request: TranslationRequest,
    current_user: User = Depends(get_current_active_user)
):
    """Translate text between Japanese and Vietnamese."""
    
    try:
        # Validate language codes
        valid_langs = ["ja", "vi"]
        if request.source_lang not in valid_langs or request.target_lang not in valid_langs:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Invalid language code. Use 'ja' for Japanese or 'vi' for Vietnamese."
            )
        
        if request.source_lang == request.target_lang:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Source and target languages must be different."
            )
        
        # Perform translation
        translation_result = await japanese_service.translate_text(
            text=request.text,
            source_lang=request.source_lang,
            target_lang=request.target_lang
        )
        
        return TranslationResponse(
            original_text=translation_result["original_text"],
            translated_text=translation_result["translated_text"],
            source_lang=translation_result["source_lang"],
            target_lang=translation_result["target_lang"],
            confidence=translation_result["confidence"]
        )
        
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error translating text: {str(e)}"
        )

@router.post("/jlpt-level", response_model=dict)
async def predict_jlpt_level(
    text: str,
    current_user: User = Depends(get_current_active_user)
):
    """Predict JLPT level of Japanese text."""
    
    try:
        jlpt_level = await japanese_service.predict_jlpt_level(text)
        
        return {
            "text": text,
            "predicted_jlpt_level": jlpt_level,
            "user_current_level": current_user.current_jlpt_level,
            "is_appropriate": jlpt_level == current_user.current_jlpt_level
        }
        
    except Exception as e:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"Error predicting JLPT level: {str(e)}"
        )

