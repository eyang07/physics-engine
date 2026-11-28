; query: golden:sqrt:defined-0
; meaning: sqrt argument is non-negative where golden:sqrt is posed: x - 1 >= 0
; unsat establishes: the hypotheses imply the claim for every real assignment
(set-info :smt-lib-version 2.6)
(set-logic QF_LRA)
(declare-fun x () Real)
(assert (>= x 1))
(assert (< (+ (- 1) x) 0))
(check-sat)
(exit)
