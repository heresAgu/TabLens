import json
from pathlib import Path
import struct
import sys
import tempfile
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]))
from install_local_electric import source_bank,mapped_pitches,existing_bank


class LocalPickupInstallTests(unittest.TestCase):
    def test_identity_cannot_overwrite_another_pickup(self):
        bridge=Path('FS Fender Telecaster Electric Guitar Bridge Pickup Direct In SM.sf3')
        self.assertEqual(source_bank(bridge),'electric-tele-bridge')
        with self.assertRaises(ValueError):source_bank(bridge,'electric-tele')
        with self.assertRaises(ValueError):source_bank(Path('unknown.sf3'))

    def test_padded_and_unpadded_compressed_sf3_have_same_key_map(self):
        def chunk(tag,data,pad=True):
            return tag+struct.pack('<I',len(data))+data+(b'\0' if pad and len(data)%2 else b'')
        inst=b'Standard'.ljust(20,b'\0')+struct.pack('<H',0)+b'EOI'.ljust(20,b'\0')+struct.pack('<H',1)
        ibag=struct.pack('<HHHH',0,0,1,0)
        igen=struct.pack('<HHHH',43,40|(84<<8),0,0)
        pdta=b'pdta'+chunk(b'inst',inst)+chunk(b'ibag',ibag)+chunk(b'igen',igen)
        with tempfile.TemporaryDirectory() as temporary:
            for padded in (False,True):
                content=b'sfbk'+chunk(b'LIST',b'sdtaX',padded)+chunk(b'LIST',pdta)
                path=Path(temporary)/('padded.sf3' if padded else 'unpadded.sf3')
                path.write_bytes(b'RIFF'+struct.pack('<I',len(content))+content)
                self.assertEqual(mapped_pitches(path),list(range(40,85)))

    def test_existing_bank_reuses_only_same_complete_original(self):
        with tempfile.TemporaryDirectory() as temporary:
            folder=Path(temporary);samples=[]
            for layer in ('soft','normal','strong'):
                name='n40_'+layer+'.flac';(folder/name).write_bytes(b'fLaC-test')
                samples.append({'midi':40,'layer':layer,'url':'/audio/instruments/electric-tele/'+name})
            manifest=folder/'manifest.json';manifest.write_text(json.dumps({'id':'electric-tele','sourceSha256':'original','samples':samples}))
            before=manifest.read_bytes()
            self.assertTrue(existing_bank(folder,'original','electric-tele',[40]))
            with self.assertRaises(ValueError):existing_bank(folder,'other','electric-tele',[40])
            self.assertEqual(manifest.read_bytes(),before)


if __name__=='__main__':unittest.main()
