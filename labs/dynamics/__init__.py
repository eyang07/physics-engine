"""Lab dynamics: media, metric geometry, ray bundles and Schwarzschild orbits."""

from labs.dynamics.media import (
    InverseMetricMedium,
    RefractiveIndexMedium,
    ScalarSpeedMedium,
    gaussian_lens_speed,
)
from labs.dynamics.metric import (
    MetricGeometry,
    kerr_equatorial_metric,
    schwarzschild_equatorial_metric,
    schwarzschild_metric,
    two_sphere_metric,
)
from labs.dynamics.ray_bundle import (
    RayBundleResult,
    integrate_ray_bundle,
    ray_bundle_coordinate_bounds,
    ray_bundle_snapshot_indices,
)
from labs.dynamics.ray_diagnostics import (
    caustic_proximity,
    ray_bundle_diagnostics,
    ray_spreading_factors,
    ray_travel_times,
    wavefront_envelope_records,
    wavefront_intensity_payload,
    wavefront_surface_payload,
)
from labs.dynamics.schwarzschild_orbits import (
    SchwarzschildOrbitKind,
    classify_schwarzschild_orbit,
    schwarzschild_effective_potential_values,
    schwarzschild_turning_points,
)

__all__ = [
    "InverseMetricMedium",
    "MetricGeometry",
    "RayBundleResult",
    "RefractiveIndexMedium",
    "ScalarSpeedMedium",
    "SchwarzschildOrbitKind",
    "caustic_proximity",
    "classify_schwarzschild_orbit",
    "gaussian_lens_speed",
    "integrate_ray_bundle",
    "kerr_equatorial_metric",
    "ray_bundle_coordinate_bounds",
    "ray_bundle_diagnostics",
    "ray_bundle_snapshot_indices",
    "ray_spreading_factors",
    "ray_travel_times",
    "schwarzschild_effective_potential_values",
    "schwarzschild_equatorial_metric",
    "schwarzschild_metric",
    "schwarzschild_turning_points",
    "two_sphere_metric",
    "wavefront_envelope_records",
    "wavefront_intensity_payload",
    "wavefront_surface_payload",
]
