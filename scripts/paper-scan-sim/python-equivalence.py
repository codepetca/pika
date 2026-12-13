"""Compare syntax trees of frozen synthetic answers and local OCR candidates; never execute them."""
import ast
import json
import sys


def equivalent(candidate, reference):
    try:
        return ast.dump(ast.parse(candidate)) == ast.dump(ast.parse(reference))
    except (SyntaxError, ValueError, RecursionError):
        return False


print(json.dumps([equivalent(pair[0], pair[1]) for pair in json.load(sys.stdin)]))
