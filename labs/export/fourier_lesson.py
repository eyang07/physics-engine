"""Versioned, deterministic export contract for the Fourier Learning Lab."""

from __future__ import annotations

from dataclasses import dataclass
import json
import math
from pathlib import Path
from typing import Any, Mapping, Sequence


FOURIER_LESSON_SCHEMA_VERSION = "fourier-lessons/v1"


def _validate_json_value(value: Any, *, path: str) -> None:
    if isinstance(value, bool) or value is None or isinstance(value, str):
        return
    if isinstance(value, (int, float)):
        if not math.isfinite(float(value)):
            raise ValueError(f"{path} must be finite")
        return
    if isinstance(value, Mapping):
        for key, item in value.items():
            if not isinstance(key, str) or not key:
                raise ValueError(f"{path} keys must be nonempty strings")
            _validate_json_value(item, path=f"{path}.{key}")
        return
    if isinstance(value, Sequence):
        for index, item in enumerate(value):
            _validate_json_value(item, path=f"{path}[{index}]")
        return
    raise TypeError(f"{path} contains a non-JSON value: {type(value).__name__}")


@dataclass(frozen=True)
class FourierLesson:
    id: str
    title: str
    kicker: str
    explanation: str
    formula: str
    data: Mapping[str, Any]

    def __post_init__(self) -> None:
        if not self.id or not self.title or not self.explanation or not self.formula:
            raise ValueError("lesson identity, title, explanation, and formula are required")
        _validate_json_value(self.data, path=f"lesson.{self.id}.data")

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "title": self.title,
            "kicker": self.kicker,
            "explanation": self.explanation,
            "formula": self.formula,
            "data": dict(self.data),
        }


@dataclass(frozen=True)
class FourierLessonBundle:
    conventions: Mapping[str, str]
    lessons: tuple[FourierLesson, ...]
    schema_version: str = FOURIER_LESSON_SCHEMA_VERSION

    def __post_init__(self) -> None:
        if self.schema_version != FOURIER_LESSON_SCHEMA_VERSION:
            raise ValueError("unsupported Fourier lesson schema version")
        if not self.lessons or len({lesson.id for lesson in self.lessons}) != len(self.lessons):
            raise ValueError("lessons must be nonempty and have unique ids")
        _validate_json_value(self.conventions, path="conventions")

    def to_dict(self) -> dict[str, Any]:
        return {
            "schemaVersion": self.schema_version,
            "conventions": dict(self.conventions),
            "lessons": [lesson.to_dict() for lesson in self.lessons],
        }

    def write_json(self, path: str | Path) -> None:
        output = Path(path)
        output.parent.mkdir(parents=True, exist_ok=True)
        output.write_text(
            json.dumps(self.to_dict(), separators=(",", ":")),
            encoding="utf-8",
        )
