UV ?= uv

.PHONY: test test-core data casestudies legacy-data viewer check

test:
	$(UV) run pytest -q -n 8

test-core:
	$(UV) run pytest -q -n 8 tests

data:
	$(UV) run python -m scripts.generate_all_examples

casestudies:
	$(UV) run python -m casestudies

legacy-data:
	$(UV) run python -m labs.legacy.scripts.generate_verification_problems

viewer:
	cd viewer && npm run build

check: test viewer
