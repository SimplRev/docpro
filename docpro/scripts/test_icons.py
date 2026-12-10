"""The bundled icon catalog is usable before installing the reader."""
import base64
import hashlib
import json
from pathlib import Path
import tarfile
import unittest

from icons import catalog, search


class OfflineIcons(unittest.TestCase):
    def test_package_matches_lock_and_search_index(self):
        reader = Path(__file__).resolve().parents[1] / 'assets' / 'reader'
        lock = json.loads((reader / 'package-lock.json').read_text(encoding='utf-8'))
        pin = lock['packages']['node_modules/@tabler/icons']
        archive = reader / pin['resolved'].removeprefix('file:')
        self.assertEqual('sha512-' + base64.b64encode(hashlib.sha512(archive.read_bytes()).digest()).decode(),
                         pin['integrity'])
        with tarfile.open(archive) as tar:
            files = {f.name for f in tar if f.name.startswith('package/icons/') and f.name.endswith('.svg')}
        index = catalog()
        self.assertEqual(files, {f'package/icons/{style}/{name}.svg'
                                 for name, entry in index.items() for style in entry['styles']})
        self.assertEqual(search(index, 'star', 'filled')[0][1], 'tabler:filled/star')
        self.assertIn('tabler:archive', {key for _, key, _ in search(index, 'document backup')})
