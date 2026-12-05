# Guitar sample attribution

The bundled guitar WAV samples in `app/web/audio/guitar/` were prepared from the University of Iowa Electronic Music Studios Musical Instrument Samples (MIS) guitar recordings. The source is the 16-bit/44.1 kHz stereo guitar set (`Guitar.stereo.1644.1`), performed by Brian Penkrot on a Raimundo 118 guitar in December 2011. The MIS collection is credited to Lawrence Fritts and the University of Iowa Electronic Music Studios.

- Source recordings: https://theremin.music.uiowa.edu/MISguitar.html
- MIS usage statement: https://theremin.music.uiowa.edu/MIS.html

The MIS site states that its recordings may be downloaded and used for projects without restrictions. TabLens splits the `mf` recordings into individual notes, trims leading silence, applies conservative noise reduction where possible, and exports 16-bit/44.1 kHz stereo WAV files. `app/prepare_guitar.py` contains the preparation procedure. The original AIFF files are not included in this repository.

## Optional steel-string and electric guitar packs

`python app/install_instruments.py` installs optional steel, electric clean and electric direct packs into `app/web/audio/instruments/`. These full recordings and the download cache are ignored by Git. Their license texts are installed alongside each manifest; scores store instrument IDs and optional amp parameters, not recordings.

- **Meta Steel Guitar** by Meta's Creative Audio team: 375 string-specific samples with three velocity layers. The installer uses the full-quality 24-bit/48 kHz WAV release, not the OGG previews used for the initial auditions. Source and CC0 1.0 license: https://github.com/facebookincubator/Meta-open-sound — release: https://github.com/facebookincubator/Meta-open-sound/releases/tag/meta-steel-guitar-v1.0.0
- **FreePats FSBS Electric Guitar Clean**, version 2026-08-07: 120 lossless FLAC samples, mapped from the author's SFZ key zones, velocity regions and alternate takes. The recording was made with a Fender electric guitar and processed through the author's amplifier/effects setup for the clean sound. Source and CC0 1.0 license: https://github.com/freepats/electric-guitar-FSBS-clean
- **FreePats FSBS Electric Guitar Direct**, version 2022-09-11: 120 raw WAV recordings with the original SFZ key/velocity/take mapping. Installed in `electric-direct/` for shared amp processing. Source and CC0 1.0 license: https://github.com/freepats/electric-guitar-FSBS-direct
- **British 4×12 cabinet response**, recorded by Bastian Karschewski / Jester Dyne Productions, from Emerald Pack 1.0 (IR 1). The unmodified CC0 response and its license are installed as `electric-direct/cabinet.wav` and `cabinet-LICENSE.txt`. Download/provenance: https://github.com/Tinkercaster/tonetinkerer/blob/main/assets/irs/JESTER-IRS-LICENSE.txt

Optional recordings are kept intact on disk. At playback, TabLens conservatively aligns leading silence and corrects reliably measured small tuning offsets. Steel-string fast strums use the B3 sustain treatment approved in local auditions; electric playback uses deterministic alternate takes. Existing Iowa sample playback keeps its previous processing and upstroke blend.

The original clean / overdrive / rock amp uses TabLens's filter/waveshaper chain and the cabinet response above. `electric-amp-calibration.json` contains fixed control-dependent output compensation, not audio data.

## Optional neural amp presets

`app/install_amp_models.py` (also called by the full instrument installer) installs these assets into the Git-ignored `app/web/audio/instruments/electric-nam/` directory. They are not embedded in scores or committed to the public repository. Existing scores keep the original amp path unless a new preset is selected.

- **NAM WASM 2.0.1**: https://github.com/tone-3000/neural-amp-modeler-wasm — the npm package declares ISC, while the upstream repository has an MIT license. The installer verifies the published package's SHA-512 and retains the package metadata and upstream license. The compiled engine includes NeuralAmpModelerCore v0.5.4 (MIT), Eigen (MPL-2.0), nlohmann JSON (MIT), and AudioDSPTools (MIT); license texts and source links are installed alongside it.
- **JVM OD1 Green capture**, named `Phillipe P JVM-OD1-GR-NoDrive-ESR0,015.nam`: https://github.com/pelennor2170/NAM_models — this collection declares **GPL-3.0**, separately from the runtime and the CC0 recordings. The original model is installed unchanged with its SHA-256, source URL, collection README and GPL text. Equipment descriptions are community supplied, not independently verified or endorsed by the manufacturer.
- **Modern 4×12 cabinet response**, Jester Dyne Productions / Bastian Karschewski, Brutal Pack 1.0 IR 9: unmodified CC0 response from https://github.com/Tinkercaster/tonetinkerer/tree/main/assets/irs . The existing British response is reused from `electric-direct/`.

The two selected presets use the same capture with independent input drive, post-cabinet EQ, cabinet selection, and optional parallel delay/short room processing authored for TabLens. `neural-amp-calibration.json` contains numerical compensation only. Its calibration and sample-level comparison with the approved auditions are reproducible in `experiments/nam-amps/`; captures, runtime binaries and audition recordings stay local. The presets represent processed fixed captures, not a complete emulation of every physical amplifier control or a reconstruction of a particular song's recording rig.

## Optional Telecaster neck input bank

The locally installed `electric-tele` recordings are rendered from the user-provided FlameStudios **FS Fender Telecaster Electric Guitar Neck Pickup Direct In SM.sf3**, Standard preset, authored by Gary Campion. The original distribution provides GPL version 3; its full license and source README are copied into the ignored local bank directory. No samples are added to the Git repository. The native instrument's explicitly mapped pitches are captured at three MIDI velocities with FluidSynth effects off; live TabLens supplies note duration, same-string releases, slides, bends and vibrato. Rebuild using `app/install_local_electric.py` with the original SF3 and a local FluidSynth DLL.


## Additional local pickup input banks

The approved FlameStudios Standard inputs are installed as separate optional banks: `electric-tele-bridge` (Telecaster bridge), `electric-lespaul-neck` (Les Paul neck), and `electric-lespaul-bridge` (Les Paul bridge). They use the corresponding user-provided **FS Fender Telecaster / FS Gibson Les Paul Electric Guitar … Pickup Direct In SM.sf3** files, authored by Gary Campion, under GPL-3.0. Each complete bank retains the original license, source README and original SHA-256. The existing Telecaster neck ID and recordings remain unchanged.

`app/install_local_electric.py` infers the target from the source filename, captures all explicitly mapped notes at three native velocities, and publishes the complete bank only after conversion succeeds. Original files are read only. `app/web/electric-sources.js` stores fixed source gains derived from the approved pickup audition's per-bank input matching, relative to the original F gain; it does not normalize individual notes, add an amp capture, or imply hardware voltage calibration. The displayed model/position comes from the original instrument name; no unverified pickup coil model or synthetic mixed pickup setting is claimed. Recordings remain Git-ignored local data.

## V4 web distribution

The online V4 build publishes the installed playback banks as static resources. Optional banks are distributed as versioned GitHub Release ZIP assets under web-audio-v1-20261205; audio/web-audio-lock.json pins each download by SHA-256. Their original attribution and license files remain alongside the playable samples. The matching web-audio-gpl-sources.zip provides the four original FlameStudios SF3 sources and GPL notices; conversion code remains in app/install_local_electric.py. Source packages are Release assets and are not downloaded during ordinary browser playback. This distribution does not include personal song recordings, sheet images, saved scores, API keys or experiment outputs.
