"""Lab verification adapters (electrodynamics and relativity obligations).

These build ``labs.legacy.verification`` IR problems for lab systems; they carry
measured evidence only, never proof.
"""

from labs.verification.electrodynamics_adapter import (
    em_invariant_obligations,
    em_invariant_verification_problem,
)
from labs.verification.relativity_adapter import (
    four_momentum_conservation_obligations,
    mass_shell_conservation_obligation,
    worldline_conservation_verification_problem,
)

__all__ = [
    "em_invariant_obligations",
    "em_invariant_verification_problem",
    "four_momentum_conservation_obligations",
    "mass_shell_conservation_obligation",
    "worldline_conservation_verification_problem",
]
