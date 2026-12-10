#!/usr/bin/env python3
"""Find section icons from the vendored Tabler index, without npm or network."""
import argparse
import json
from pathlib import Path
import tarfile


def catalog():
    reader = Path(__file__).resolve().parents[1] / 'assets' / 'reader'
    manifest = json.loads((reader / 'package.json').read_text(encoding='utf-8'))
    archive = manifest['dependencies']['@tabler/icons'].removeprefix('file:')
    with tarfile.open(reader / archive, 'r|gz') as package:
        for item in package:
            if item.name == 'package/icons.json':
                return json.load(package.extractfile(item))
    raise ValueError('Tabler package is missing icons.json')


def search(index, query, style='outline'):
    terms = query.casefold().split()
    matches = []
    for name, item in index.items():
        fields = [name, item['category'].casefold(), *(str(t).casefold() for t in item['tags'] if t is not None)]
        if not all(any(term in field for field in fields) for term in terms):
            continue
        score = (name != query.casefold(), not name.startswith(query.casefold()), len(name), name)
        for variant in ('outline', 'filled'):
            if variant in item['styles'] and style in ('all', variant):
                key = 'tabler:' + ('filled/' if variant == 'filled' else '') + name
                matches.append((score, key, item))
    return sorted(matches, key=lambda row: row[:2])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('query', help='English name, category or tag')
    parser.add_argument('--style', choices=('outline', 'filled', 'all'), default='outline')
    parser.add_argument('--limit', type=int, default=12)
    args = parser.parse_args()
    if args.limit < 1:
        parser.error('--limit must be positive')
    for _, key, item in search(catalog(), args.query, args.style)[:args.limit]:
        tags = ', '.join(str(tag) for tag in item['tags'][:5] if tag is not None)
        print(f"{key}\t{item['category']}\t{tags}")


if __name__ == '__main__':
    main()
