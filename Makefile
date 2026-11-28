UV ?= uv

.PHONY: test data viewer check

test:
	$(UV) run pytest -q

data:
	$(UV) run python -m scripts.generate_all_examples

viewer:
	cd viewer && npm run build

check: test viewer
