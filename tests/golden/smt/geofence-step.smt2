; query: golden:geofence-step
; meaning: geofence step under |v1| <= 1/8
; unsat establishes: the hypotheses imply the claim for every real assignment
(set-info :smt-lib-version 2.6)
(set-logic QF_LRA)
(declare-fun q1 () Real)
(declare-fun v1 () Real)
(assert (<= (ite (>= (+ (- 1) (* (- 1) q1)) (+ (- 1) q1)) (+ (- 1) (* (- 1) q1)) (+ (- 1) q1)) 0))
(assert (<= (ite (>= v1 0) v1 (- v1)) (/ 1 8)))
(assert (> (ite (>= (+ (- 1) (* (- 1) (ite (and (<= q1 (- (/ 3 4))) (< v1 0)) (+ (/ 1 32) q1 (* (/ 1 4) v1)) (ite (and (>= q1 (/ 3 4)) (> v1 0)) (+ (- (/ 1 32)) q1 (* (/ 1 4) v1)) (+ q1 (* (/ 1 4) v1)))))) (+ (- 1) (ite (and (<= q1 (- (/ 3 4))) (< v1 0)) (+ (/ 1 32) q1 (* (/ 1 4) v1)) (ite (and (>= q1 (/ 3 4)) (> v1 0)) (+ (- (/ 1 32)) q1 (* (/ 1 4) v1)) (+ q1 (* (/ 1 4) v1)))))) (+ (- 1) (* (- 1) (ite (and (<= q1 (- (/ 3 4))) (< v1 0)) (+ (/ 1 32) q1 (* (/ 1 4) v1)) (ite (and (>= q1 (/ 3 4)) (> v1 0)) (+ (- (/ 1 32)) q1 (* (/ 1 4) v1)) (+ q1 (* (/ 1 4) v1)))))) (+ (- 1) (ite (and (<= q1 (- (/ 3 4))) (< v1 0)) (+ (/ 1 32) q1 (* (/ 1 4) v1)) (ite (and (>= q1 (/ 3 4)) (> v1 0)) (+ (- (/ 1 32)) q1 (* (/ 1 4) v1)) (+ q1 (* (/ 1 4) v1)))))) 0))
(check-sat)
(exit)
