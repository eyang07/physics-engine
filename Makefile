UV ?= uv

.PHONY: test test-core data casestudies schemas legacy-data viewer check

test:
	$(UV) run pytest -q -n 8

test-core:
	$(UV) run pytest -q -n 8 tests

data: casestudies
	$(UV) run python -m scripts.generate_all_examples

casestudies:
	$(UV) run python -m casestudies --viewer viewer/public/data/casestudies

schemas:
	$(UV) run python -m engine.package_schema

legacy-data:
	$(UV) run python -m labs.legacy.scripts.generate_verification_problems

viewer:
	cd viewer && npm run build

check: test viewer
