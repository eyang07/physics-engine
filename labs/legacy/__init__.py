"""Legacy verification IR and packaging, kept out of the core path.

``labs.legacy`` holds the verification-problem/v3 and v4 IR, its package
writer, the stub adapters, the reachability hand-off and the exporters that
the current viewer still reads. Nothing in ``engine/`` imports it.
"""
