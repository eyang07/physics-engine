; query: golden:polynomial
; meaning: a nonlinear polynomial inequality on a box
; unsat establishes: the hypotheses imply the claim for every real assignment
(set-info :smt-lib-version 2.6)
(set-logic QF_NRA)
(declare-fun x () Real)
(declare-fun y () Real)
(assert (>= x 1))
(assert (>= y (- (/ 3 2))))
(assert (< (+ (* x x x) (* y y) (* (- 2) x y)) (- (/ 7 3))))
(check-sat)
(exit)
