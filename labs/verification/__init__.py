"""Lab verification adapters (electrodynamics and relativity obligations).

These build ``engine.verification`` IR problems for lab systems; they carry
measured evidence only, never proof.
"""

from labs.verification.electrodynamics_adapter import (
    em_invariant_obligations,
    em_invariant_verification_problem,
)

__all__ = [
    "em_invariant_obligations",
    "em_invariant_verification_problem",
]
