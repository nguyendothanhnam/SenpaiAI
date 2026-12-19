from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, Field, StrictBool
from sqlalchemy.orm import Session

from ..core.auth import get_current_active_user
from ..core.database import get_db
from ..models.database import User
from ..services import minigame_rewards as rewards

router = APIRouter(prefix='/minigames/rewards', tags=['minigame rewards'])


class StartRound(BaseModel):
    model_config = ConfigDict(extra='forbid')
    user_id: int = Field(gt=0)
    client_id: str = Field(min_length=1, max_length=180)
    game: Literal['falling', 'shiritori', 'cipher', 'memory', 'battle', 'workshop', 'wordsearch', 'ninja', 'missing']
    level: Literal['N5', 'N4', 'N3', 'N2', 'N1']
    use_pet_buffs: StrictBool = False
    mode: Literal['timed_practice'] | None = None


class FinishRound(BaseModel):
    model_config = ConfigDict(extra='forbid')
    correct: int = Field(ge=0, le=500, strict=True)
    mistakes: int = Field(ge=0, le=500, strict=True)
    elapsed_ms: int = Field(ge=0, le=7_200_000, strict=True)
    reason: Literal['lives', 'completed', 'exhausted', 'endsN', 'quit']
    client_id: str | None = Field(default=None, min_length=1, max_length=180)


@router.get('')
def overview(user: User = Depends(get_current_active_user), db: Session = Depends(get_db)):
    return rewards.overview(db, user.id)


@router.post('/rounds')
def start(body: StartRound, user: User = Depends(get_current_active_user), db: Session = Depends(get_db)):
    try:
        result = rewards.start_round(db, user.id, body)
        db.commit()
        return result
    except Exception:
        db.rollback()
        raise


@router.post('/rounds/{receipt}/finish')
def finish(receipt: str, body: FinishRound, user: User = Depends(get_current_active_user), db: Session = Depends(get_db)):
    try:
        result = rewards.finish_round(db, user.id, receipt, body)
        db.commit()
        return result
    except Exception:
        db.rollback()
        raise
