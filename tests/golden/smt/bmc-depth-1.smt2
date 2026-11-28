; query: golden:bmc-depth-1
; meaning: one unrolled step
; unsat establishes: the hypotheses imply the claim for every real assignment
(set-info :smt-lib-version 2.6)
(set-logic QF_LRA)
(declare-fun q1@0 () Real)
(declare-fun q1@1 () Real)
(declare-fun v1@0 () Real)
(declare-fun v1@1 () Real)
(assert (and (<= (- (/ 3 4)) q1@0) (<= q1@0 (/ 3 4))))
(assert (= q1@1 (ite (and (<= q1@0 (- (/ 3 4))) (< v1@0 0)) (+ (/ 1 32) q1@0 (* (/ 1 4) v1@0)) (ite (and (>= q1@0 (/ 3 4)) (> v1@0 0)) (+ (- (/ 1 32)) q1@0 (* (/ 1 4) v1@0)) (+ q1@0 (* (/ 1 4) v1@0))))))
(assert (= v1@1 (ite (and (<= q1@0 (- (/ 3 4))) (< v1@0 0)) (+ (/ 1 4) v1@0) (ite (and (>= q1@0 (/ 3 4)) (> v1@0 0)) (+ (- (/ 1 4)) v1@0) v1@0))))
(assert (not (and (>= q1@1 (- 1)) (<= q1@1 1))))
(check-sat)
(exit)
