"""SymPy to SMT-LIB 2 text, fail-closed.

Generalises the private whitelist of ``engine/verification/enclosure.py``: only
the nodes listed below are lowered, and anything else raises
:class:`UnsupportedSmtNodeError` instead of being approximated.

Terms: ``Symbol`` (declared ``Real``), exact ``Integer``/``Rational``, ``Add``,
``Mul``, ``Pow`` with a non-negative integer exponent, ``Abs``, ``Max``,
``Min`` (as ``ite``), ``Piecewise`` with first-match semantics (nested
``ite``; a final ``True`` branch is required) and ``sqrt``. Formulas:
``And``/``Or``/``Not``, ``true``/``false`` and the relations
``<, <=, >, >=, =, !=``.

``sqrt(a)`` is lowered through a fresh variable ``y`` with ``y >= 0`` and
``y*y = a``. Those definitional constraints are unsatisfiable where ``a < 0``,
so they would silently restrict the domain; every lowered ``sqrt`` therefore
returns the side-condition ``a >= 0`` in :attr:`LoweredProblem.definedness`,
which the caller must close as its own query.

Symbols are identified by name in SMT-LIB, so two distinct SymPy symbols
with the same name (``Symbol("a", real=True)`` and ``Symbol("a")``, or a
``Dummy``) would silently become one variable; any such collision raises.

Output is canonical: symbols are declared in sorted name order, commutative
arguments are sorted by ``sympy.default_sort_key`` and nothing depends on hash
order. The logic is ``QF_LRA`` when every product has at most one non-constant
factor and no ``sqrt`` occurs, else ``QF_NRA``.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Sequence

import sympy as sp

LOGIC_LINEAR = "QF_LRA"
LOGIC_NONLINEAR = "QF_NRA"
SMT_LOGICS = (LOGIC_LINEAR, LOGIC_NONLINEAR)

_SIMPLE_SYMBOL = re.compile(r"^[A-Za-z~!@$%^&*_+=<>.?/\-][A-Za-z0-9~!@$%^&*_+=<>.?/\-]*$")
_RESERVED = {"true", "false", "ite", "and", "or", "not", "let", "forall", "exists", "_", "!"}
_SQRT_PREFIX = "sqrt!"
# Assumptions a symbol may carry. Anything stronger (positive, integer, ...)
# would let SymPy simplify using facts the Real declaration does not encode.
_ALLOWED_ASSUMPTIONS = frozenset(
    key for key, value in sp.Symbol("x", real=True).assumptions0.items() if value
)
_RELATIONS = {
    sp.StrictLessThan: "<",
    sp.LessThan: "<=",
    sp.StrictGreaterThan: ">",
    sp.GreaterThan: ">=",
    sp.Equality: "=",
}


class UnsupportedSmtNodeError(ValueError):
    """Raised for any SymPy node outside the SMT lowering whitelist."""


def smt_symbol(name: str) -> str:
    """An SMT-LIB symbol for ``name``, quoted with ``|...|`` when needed."""

    if not name or "|" in name or "\\" in name:
        raise UnsupportedSmtNodeError(f"symbol name {name!r} cannot be an SMT-LIB symbol")
    if _SIMPLE_SYMBOL.match(name) and name not in _RESERVED:
        return name
    return f"|{name}|"


def smt_rational(value: sp.Rational) -> str:
    """Exact rational literal: ``n``, ``(- n)``, ``(/ p q)`` or ``(- (/ p q))``."""

    value = sp.Rational(value)
    p, q = abs(int(value.p)), int(value.q)
    body = str(p) if q == 1 else f"(/ {p} {q})"
    return f"(- {body})" if value < 0 else body


def _sorted(args: Sequence[sp.Basic]) -> list[sp.Basic]:
    return sorted(args, key=sp.default_sort_key)


@dataclass
class _Context:
    symbols: set[str] = field(default_factory=set)
    by_name: dict[str, sp.Symbol] = field(default_factory=dict)
    sqrt_vars: dict[sp.Basic, str] = field(default_factory=dict)
    sqrt_defs: list[str] = field(default_factory=list)
    definedness: list[sp.Basic] = field(default_factory=list)
    nonlinear: bool = False


def _term(node: sp.Basic, ctx: _Context) -> str:
    if isinstance(node, sp.Symbol):
        if node.name.startswith(_SQRT_PREFIX):
            raise UnsupportedSmtNodeError(f"symbol name {node.name!r} is reserved")
        extra = {k for k, v in node.assumptions0.items() if v} - _ALLOWED_ASSUMPTIONS
        if extra:
            raise UnsupportedSmtNodeError(
                f"symbol {node.name!r} carries assumptions {sorted(extra)} that a "
                "Real declaration does not encode"
            )
        seen = ctx.by_name.setdefault(node.name, node)
        if seen != node:
            # Two distinct SymPy symbols would become one solver variable.
            raise UnsupportedSmtNodeError(
                f"two distinct symbols share the name {node.name!r} "
                f"({sp.srepr(seen)} and {sp.srepr(node)}); rename one"
            )
        ctx.symbols.add(node.name)
        return smt_symbol(node.name)
    if isinstance(node, sp.Float):
        raise UnsupportedSmtNodeError(
            f"floating-point literal {node!r} is not allowed; SMT lowering is exact-rational"
        )
    if isinstance(node, sp.Rational):
        return smt_rational(node)
    if isinstance(node, sp.Add):
        return "(+ " + " ".join(_term(arg, ctx) for arg in _sorted(node.args)) + ")"
    if isinstance(node, sp.Mul):
        args = _sorted(node.args)
        if sum(1 for arg in args if not arg.is_number) > 1:
            ctx.nonlinear = True
        return "(* " + " ".join(_term(arg, ctx) for arg in args) + ")"
    if isinstance(node, sp.Pow):
        return _pow(node, ctx)
    if isinstance(node, sp.Abs):
        inner = _term(node.args[0], ctx)
        return f"(ite (>= {inner} 0) {inner} (- {inner}))"
    if isinstance(node, (sp.Max, sp.Min)):
        op = ">=" if isinstance(node, sp.Max) else "<="
        args = [_term(arg, ctx) for arg in _sorted(node.args)]
        result = args[-1]
        for arg in reversed(args[:-1]):
            result = f"(ite ({op} {arg} {result}) {arg} {result})"
        return result
    if isinstance(node, sp.Piecewise):
        return _piecewise(node, ctx)
    raise UnsupportedSmtNodeError(
        f"unsupported expression node {type(node).__name__}: {node!r}"
    )


def _pow(node: sp.Pow, ctx: _Context) -> str:
    base, exponent = node.args
    if exponent == sp.Rational(1, 2):
        if node in ctx.sqrt_vars:
            return ctx.sqrt_vars[node]
        inner = _term(base, ctx)  # nested sqrt nodes are numbered first
        name = f"{_SQRT_PREFIX}{len(ctx.sqrt_vars)}"
        ctx.sqrt_vars[node] = name
        ctx.sqrt_defs.append(f"(assert (>= {name} 0))")
        ctx.sqrt_defs.append(f"(assert (= (* {name} {name}) {inner}))")
        ctx.definedness.append(sp.GreaterThan(base, 0, evaluate=False))
        ctx.nonlinear = True
        return name
    if not isinstance(exponent, sp.Integer) or exponent < 0:
        raise UnsupportedSmtNodeError(
            f"unsupported exponent {exponent!r} in {node!r}; only non-negative "
            "integer powers and sqrt are lowered"
        )
    power = int(exponent)
    if power == 0:
        _term(base, ctx)
        return "1"
    inner = _term(base, ctx)
    if power == 1:
        return inner
    if not base.is_number:
        ctx.nonlinear = True
    return "(* " + " ".join([inner] * power) + ")"


def _piecewise(node: sp.Piecewise, ctx: _Context) -> str:
    pieces = list(node.args)
    if pieces[-1].cond is not sp.true:
        raise UnsupportedSmtNodeError(
            f"Piecewise without a final True branch is partial: {node!r}"
        )
    result = _term(pieces[-1].expr, ctx)
    for piece in reversed(pieces[:-1]):
        result = f"(ite {_formula(piece.cond, ctx)} {_term(piece.expr, ctx)} {result})"
    return result


def _formula(node: sp.Basic, ctx: _Context) -> str:
    if node is sp.true:
        return "true"
    if node is sp.false:
        return "false"
    if isinstance(node, (sp.And, sp.Or)):
        op = "and" if isinstance(node, sp.And) else "or"
        return f"({op} " + " ".join(_formula(arg, ctx) for arg in _sorted(node.args)) + ")"
    if isinstance(node, sp.Not):
        return f"(not {_formula(node.args[0], ctx)})"
    if isinstance(node, sp.Unequality):
        return f"(not (= {_term(node.lhs, ctx)} {_term(node.rhs, ctx)}))"
    for relation, op in _RELATIONS.items():
        if type(node) is relation:
            return f"({op} {_term(node.lhs, ctx)} {_term(node.rhs, ctx)})"
    raise UnsupportedSmtNodeError(
        f"unsupported formula node {type(node).__name__}: {node!r}"
    )


@dataclass(frozen=True)
class LoweredFormula:
    """One formula as an SMT-LIB term, for embedding in a larger script."""

    text: str
    symbols: tuple[str, ...]
    nonlinear: bool


def lower_formula(formula: sp.Basic) -> LoweredFormula:
    """Lower one formula without declarations; ``sqrt`` is rejected here
    because its definitional constraints cannot be embedded in a term."""

    ctx = _Context()
    text = _formula(sp.sympify(formula), ctx)
    if ctx.sqrt_vars:
        raise UnsupportedSmtNodeError("sqrt cannot be lowered inside an embedded formula")
    return LoweredFormula(text, tuple(sorted(ctx.symbols)), ctx.nonlinear)


@dataclass(frozen=True)
class LoweredProblem:
    """A conjunction of SymPy formulas lowered to one SMT-LIB 2 script."""

    logic: str
    text: str
    symbols: tuple[str, ...]
    definedness: tuple[sp.Basic, ...] = ()

    def __post_init__(self) -> None:
        if self.logic not in SMT_LOGICS:
            raise ValueError(f"logic must be one of {SMT_LOGICS}")
        if tuple(sorted(self.symbols)) != self.symbols:
            raise ValueError("symbols must be in sorted order")


def lower_assertions(
    assertions: Sequence[sp.Basic],
    *,
    comments: Sequence[str] = (),
) -> LoweredProblem:
    """Lower a conjunction of SymPy formulas to a canonical SMT-LIB 2 script.

    The script declares every symbol as ``Real`` and asserts each formula in
    the given order; ``(check-sat)`` returning ``unsat`` means the conjunction
    has no real solution. ``comments`` are emitted as leading ``;`` lines.
    """

    if not assertions:
        raise ValueError("at least one assertion is required")
    ctx = _Context()
    bodies = [_formula(sp.sympify(assertion), ctx) for assertion in assertions]
    logic = LOGIC_NONLINEAR if ctx.nonlinear else LOGIC_LINEAR
    symbols = tuple(sorted(ctx.symbols))
    lines = [f"; {line}" if line else ";" for comment in comments for line in comment.splitlines()]
    lines += ["(set-info :smt-lib-version 2.6)", f"(set-logic {logic})"]
    lines += [f"(declare-fun {smt_symbol(name)} () Real)" for name in symbols]
    lines += [f"(declare-fun {name} () Real)" for name in ctx.sqrt_vars.values()]
    lines += ctx.sqrt_defs
    lines += [f"(assert {body})" for body in bodies]
    lines += ["(check-sat)", "(exit)"]
    return LoweredProblem(
        logic=logic,
        text="\n".join(lines) + "\n",
        symbols=symbols,
        definedness=tuple(ctx.definedness),
    )


__all__ = [
    "LOGIC_LINEAR",
    "LOGIC_NONLINEAR",
    "LoweredFormula",
    "LoweredProblem",
    "SMT_LOGICS",
    "UnsupportedSmtNodeError",
    "lower_assertions",
    "lower_formula",
    "smt_rational",
    "smt_symbol",
]
