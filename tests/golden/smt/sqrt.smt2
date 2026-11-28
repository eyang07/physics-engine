; query: golden:sqrt
; meaning: sqrt(x - 1) <= x for x >= 1
; unsat establishes: the hypotheses imply the claim for every real assignment
(set-info :smt-lib-version 2.6)
(set-logic QF_NRA)
(declare-fun x () Real)
(declare-fun sqrt!0 () Real)
(assert (>= sqrt!0 0))
(assert (= (* sqrt!0 sqrt!0) (+ (- 1) x)))
(assert (>= x 1))
(assert (> sqrt!0 x))
(check-sat)
(exit)
