import copy
import json
from pathlib import Path
import sys
import tempfile
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from tone_library import ToneLibrary
from library import LibraryConflict


def preset(identifier='saved:test'):
    return {'id':identifier,'name':'温暖主奏','settings':{'engine':'studio-v1','style':'overdrive','drive':52,'brightness':50,'level':80}}


class ToneLibraryTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.root=Path(self.temp.name)/'音色库';self.library=ToneLibrary(self.root)
    def tearDown(self):self.temp.cleanup()
    def test_update_persists_and_conflicting_writes_do_not_overwrite(self):
        item=self.library.save({'preset':preset()})['preset'];modified=copy.deepcopy(item);modified['settings']['drive']=61
        latest=self.library.save({'preset':modified,'revision':item['revision']})['preset']
        self.assertEqual(ToneLibrary(self.root).list()['presets'][0],latest)
        with self.assertRaises(LibraryConflict):self.library.save({'preset':item,'revision':item['revision']})
        backup=next((self.root/'.备份').glob('*.tone.json'))
        self.assertEqual(json.loads(backup.read_text(encoding='utf8'))['settings']['drive'],52)
    def test_factory_ids_and_path_traversal_cannot_be_written(self):
        for identifier in ['studio-lead','../escape','saved:../../escape','saved:x/y']:
            with self.assertRaises(ValueError):self.library.save({'preset':preset(identifier)})
        self.assertFalse(self.root.exists())
    def test_invalid_settings_rejected_without_any_writes(self):
        for settings in [{'drive':float('nan')},{'drive':True},{'chorus':{'enabled':True,'mix':100,'rateHz':1,'depth':40}},{'source':'../../anything'},{'file':'secret'}]:
            item=preset();item['settings'].update(settings)
            with self.assertRaises(ValueError):self.library.save({'preset':item})
        self.assertFalse(self.root.exists())
    def test_migration_is_idempotent_and_preserves_newer_file(self):
        old=preset();first=self.library.migrate({'presets':[old]})['presets'][0]
        new=copy.deepcopy(first);new['settings']['drive']=64
        self.library.save({'preset':new,'revision':first['revision']})
        result=self.library.migrate({'presets':[old]})['presets']
        self.assertEqual(len(result),1);self.assertEqual(result[0]['settings']['drive'],64)
    def test_new_pickup_banks_round_trip_in_user_presets(self):
        for source in ('electric-tele-bridge','electric-lespaul-neck','electric-lespaul-bridge'):
            item=preset('saved:'+source);item['settings']['source']=source
            self.library.save({'preset':item})
        values=ToneLibrary(self.root).list()['presets']
        self.assertEqual({v['settings']['source'] for v in values},{'electric-tele-bridge','electric-lespaul-neck','electric-lespaul-bridge'})

    def test_delete_keeps_recoverable_copy_and_stale_save_fails(self):
        item=self.library.save({'preset':preset()})['preset']
        self.library.delete({'id':item['id'],'revision':item['revision']})
        self.assertEqual(self.library.list()['presets'],[])
        self.assertEqual(len(list((self.root/'.回收站').rglob('*.tone.json'))),1)
        with self.assertRaises(LibraryConflict):self.library.save({'preset':item,'revision':item['revision']})


if __name__=='__main__':unittest.main()
