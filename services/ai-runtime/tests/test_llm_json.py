import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.main import parse_json


class ProviderJsonTests(unittest.TestCase):
    def test_parses_plain_json_and_code_fences(self):
        self.assertEqual(parse_json('{"completed":true}'), {"completed": True})
        self.assertEqual(parse_json('```json\n{"completed":true}\n```'), {"completed": True})

    def test_extracts_object_from_harmless_provider_preamble(self):
        self.assertEqual(parse_json('Result:\n{"completed":true,"confidence":0.9}\nDone.'), {"completed": True, "confidence": 0.9})

    def test_rejects_missing_or_non_object_json(self):
        with self.assertRaises(json.JSONDecodeError):
            parse_json('not json')
        with self.assertRaisesRegex(ValueError, 'JSON object'):
            parse_json('[1,2,3]')


if __name__ == "__main__":
    unittest.main()
