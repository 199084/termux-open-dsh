"""Regression cases for modern multi-layer bundles and nested preset scopes."""
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]

class CheckerTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='dsh-check-test-')
        self.profile = Path(self.temp.name)
        bundle = self.profile / 'node_modules/fixture'
        bundle.mkdir(parents=True)
        (self.profile / 'package.json').write_text(json.dumps({'dsh':{'profile':{'bundles':['fixture']}}}))
        (bundle / 'package.json').write_text(json.dumps({'name':'fixture','dsh':{'bundle':{'patch':['first.yml','second.yml']}}}))
        (bundle / 'first.yml').write_text('- insert:\n    - id: core\n      name: core\n')
        (bundle / 'second.yml').write_text('- insert:\n    - id: preset\n      config:\n        plugins:\n          - id: core\n            name: nested-core\n')
        self.patch = self.profile / 'cordis.patch.yml'

    def tearDown(self):
        self.temp.cleanup()

    def run_checker(self,*args):
        return subprocess.run([shutil.which('node'),str(ROOT/'dsh-check-duplicates.js'),str(self.profile),*args],capture_output=True,text=True,timeout=10)

    def test_nested_ids_do_not_conflict(self):
        self.patch.write_text('- insert:\n    - id: local\n      config:\n        plugins:\n          - id: core\n')
        result = self.run_checker()
        self.assertEqual(result.returncode,0,result.stderr)

    def test_first_bundle_layer_is_checked_and_fix_preserves_comment(self):
        self.patch.write_text('- insert:\n    - id: core\n      name: duplicate\n    # keep me\n    - id: local\n      name: local\n')
        self.assertEqual(self.run_checker().returncode,2)
        result = self.run_checker('--fix')
        self.assertEqual(result.returncode,0,result.stderr)
        text=self.patch.read_text()
        self.assertNotIn('id: core',text)
        self.assertIn('# keep me',text)
        self.assertIn('id: local',text)
        self.assertEqual(len(list(self.profile.glob('cordis.patch.yml.bak-*'))),1)
        self.assertEqual(self.run_checker().returncode,0)

    def test_check_is_read_only(self):
        original='- insert:\n    - id: core\n    - id: local\n'
        self.patch.write_text(original)
        self.assertEqual(self.run_checker().returncode,2)
        self.assertEqual(self.patch.read_text(),original)

if __name__=='__main__':
    unittest.main(verbosity=2)
