UV ?= uv

.PHONY: test test-core data viewer check

test:
	$(UV) run pytest -q

test-core:
	$(UV) run pytest -q tests

data:
	$(UV) run python -m scripts.generate_all_examples

viewer:
	cd viewer && npm run build

check: test viewer
