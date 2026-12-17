"""Boundary validation for normalized settings consumed by the C++ engine."""
from typing import Annotated, Literal, Optional

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator, model_validator

Identifier = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{1,80}$")]
Unit = Annotated[float, Field(ge=0, le=1)]
Meters = Annotated[float, Field(ge=-1000, le=1000)]
Point = tuple[Unit, Unit]
World = tuple[Meters, Meters]
EVENTS = ("COLLISION_RISK", "PEDESTRIAN_ZONE_INTRUSION", "FORKLIFT_ZONE_INTRUSION",
          "LOADING_ZONE_CONFLICT", "FORKLIFT_OVERSPEED")


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


def cross(a, b, c):
    return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])


def intersects(a, b, c, d):
    s, t, u, v = cross(a, b, c), cross(a, b, d), cross(c, d, a), cross(c, d, b)
    tolerance = 1e-10

    def on(p, x, y):
        return all(min(x[i], y[i]) - tolerance <= p[i] <= max(x[i], y[i]) + tolerance for i in (0, 1))
    return ((s * t < 0 and u * v < 0) or (abs(s) <= tolerance and on(c, a, b)) or
            (abs(t) <= tolerance and on(d, a, b)) or (abs(u) <= tolerance and on(a, c, d)) or
            (abs(v) <= tolerance and on(b, c, d)))


class Zone(Strict):
    id: Identifier
    name: str = Field(min_length=1, max_length=70)
    type: Literal["PEDESTRIAN_ZONE", "FORKLIFT_ZONE", "LOADING_ZONE"]
    color: str = Field(default="#24B8D3", pattern=r"^#[0-9a-fA-F]{6}$")
    enabled: bool = True
    vertices: list[Point] = Field(min_length=3, max_length=64)

    @field_validator("vertices")
    @classmethod
    def simple_polygon(cls, vertices):
        size = len(vertices)
        edges = list(zip(vertices, vertices[1:] + vertices[:1]))
        area = 0
        for i, (a, b) in enumerate(edges):
            if (a[0] - b[0])**2 + (a[1] - b[1])**2 < 1e-12:
                raise ValueError("Repeated polygon vertex")
            area += a[0] * b[1] - a[1] * b[0]
            for j in range(i + 2, size):
                if (i, j) != (0, size - 1) and intersects(a, b, *edges[j]):
                    raise ValueError("Self-intersecting polygon")
        if abs(area) <= 1e-6:
            raise ValueError("Polygon area is too small")
        return vertices


class Line(Strict):
    id: Identifier
    name: str = Field(min_length=1, max_length=70)
    a: tuple[Point, Point]
    b: tuple[Point, Point]
    distance: float = Field(gt=0, le=100)
    limit: float = Field(gt=0, le=80)
    direction: Literal["A_TO_B", "B_TO_A", "BOTH"] = "A_TO_B"
    min_time: float = Field(default=.15, ge=.04, le=30)
    max_time: float = Field(default=10, gt=.04, le=120)
    verified: bool = False
    enabled: bool = True

    @model_validator(mode="after")
    def geometry(self):
        if self.min_time >= self.max_time or any(a == b for a, b in (self.a, self.b)):
            raise ValueError("Invalid line endpoints or elapsed time")
        if intersects(*self.a, *self.b):
            raise ValueError("Measurement lines must be disjoint")
        return self


class CalibrationPoint(Strict):
    image: Point
    world: World


class Calibration(Strict):
    points: list[CalibrationPoint] = Field(max_length=64)


class Rule(Strict):
    enabled: bool = True
    sensitivity: Unit = .65
    confidence: Unit = .30
    enter: float = Field(default=.35, ge=0, le=30)
    release: float = Field(default=.45, ge=0, le=30)
    cooldown: float = Field(default=2, ge=0, le=300)
    risk_threshold: Literal["CAUTION", "WARNING", "CRITICAL"] = "WARNING"
    snapshot: bool = True
    retention_days: int = Field(default=14, ge=1, le=365)


class Collision(Strict):
    horizon: float = Field(default=4, ge=.25, le=15)
    safe_distance: float = Field(default=1.5, ge=.1, le=12)
    relative_envelope: float = Field(default=.09, ge=.01, le=.5)
    warning_time: float = Field(default=3, ge=.05, le=15)
    critical_time: float = Field(default=1, ge=.05, le=15)
    tracking_threshold: Unit = .45

    @model_validator(mode="after")
    def time_order(self):
        if not self.critical_time <= self.warning_time <= self.horizon:
            raise ValueError("Require critical time <= warning time <= horizon")
        return self


class Configuration(Strict):
    revision: int = Field(default=0, ge=0)
    source_scope: Identifier = "logistics"
    detector_threshold: Annotated[float, Field(ge=.1, le=.99)] = .35
    forklift_anchor: Point = (.5, 1.)
    collision: Collision = Field(default_factory=Collision)
    calibration: list[CalibrationPoint] = Field(default_factory=list, max_length=64)
    zones: list[Zone] = Field(default_factory=list, max_length=24)
    lines: list[Line] = Field(default_factory=list, max_length=12)
    rules: dict[str, Rule] = Field(default_factory=lambda: {key: Rule() for key in EVENTS})

    @model_validator(mode="after")
    def unique_keys(self):
        if set(self.rules) != set(EVENTS):
            raise ValueError("Exactly five event rules are required")
        if any(len({item.id for item in group}) != len(group) for group in (self.zones, self.lines)):
            raise ValueError("Duplicate zone or measurement line ID")
        return self


class Start(Strict):
    source_id: Identifier = "logistics"
    model_id: Optional[Literal["fp32", "int8"]] = None
    mode: Literal["LIVE INFERENCE", "RECORDED INFERENCE REPLAY"] = "LIVE INFERENCE"
    seek: float = Field(default=0, ge=0, le=120)


class DemoStart(Strict):
    scenario_id: Identifier
    apply_preset: bool = True
    loop: bool = False


class ModelSelection(Strict):
    model_id: Literal["fp32", "int8"]


class BenchmarkStart(Strict):
    samples: int = Field(default=64, ge=8, le=213)
    threads: int = Field(default=2, ge=1, le=8)


class InferenceStatus(BaseModel):
    state: str
    mode: Optional[str] = None
    source_id: Optional[str] = None
    model_id: Optional[str] = None
    model_version: Optional[str] = None
    run_id: Optional[str] = None
    error: Optional[str] = None
    exit_code: Optional[int] = None


class Health(BaseModel):
    status: str
    engine_available: bool
    model_available: bool
    replay_available: bool
    version: str
