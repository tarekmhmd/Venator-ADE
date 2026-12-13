# Speech assets: sources, checksums and licensing

VENATOR's local speech feature downloads its engine and voices at runtime. Every download is pinned to a size and SHA-256 in source, and is rejected when either differs. This page records what is downloaded, how it was verified, and what needs a licensing decision.

## Sources

| Asset                                              | Source                                        | Pinned in                                        |
| -------------------------------------------------- | --------------------------------------------- | ------------------------------------------------ |
| Engine libraries (per platform) and eSpeak-ng data | `pingdotgg/audio.cpp` release `t3-2026.11.30` | `packages/audio-cpp/src/runtime.ts`              |
| Reference voice clips (LibriTTS-R recordings)      | `pingdotgg/audio.cpp` release `t3-2026.11.17` | `apps/server/src/speech/LocalSpeechSynthesis.ts` |
| Model weights (Kokoro, Pocket TTS, Piper, others)  | Hugging Face, pinned revisions                | `apps/server/src/speech/LocalSpeechSynthesis.ts` |

## Integrity verification

On 2026-12-13 every upstream asset pinned for the engine and the reference voice clips was downloaded and compared with its pin. All 11 matched in both size and SHA-256:

| File                                                | Size (bytes) | SHA-256 matches pin |
| --------------------------------------------------- | ------------ | ------------------- |
| `audio-t3-2026.11.30-lib-macos-arm64-metal.tar.gz`  | 16,899,419   | yes                 |
| `audio-t3-2026.11.30-lib-macos-x64-cpu.tar.gz`      | 18,015,764   | yes                 |
| `audio-t3-2026.11.30-lib-linux-x64-vulkan.tar.gz`   | 49,079,881   | yes                 |
| `audio-t3-2026.11.30-lib-linux-arm64-vulkan.tar.gz` | 42,474,999   | yes                 |
| `audio-t3-2026.11.30-lib-windows-arm64-vulkan.zip`  | 36,353,028   | yes                 |
| `audio-t3-2026.11.30-lib-windows-x64-vulkan.zip`    | 36,031,915   | yes                 |
| `audio-t3-2026.11.30-espeak-ng-data.bin`            | 18,383,744   | yes                 |
| `audio-t3-2026.11.17-voice-female-1.wav`            | 339,918      | yes                 |
| `audio-t3-2026.11.17-voice-male-1.wav`              | 403,278      | yes                 |
| `audio-t3-2026.11.17-voice-female-2.wav`            | 443,598      | yes                 |
| `audio-t3-2026.11.17-voice-male-2.wav`              | 391,758      | yes                 |

This checks that the upstream files are intact. It does not check that they are safe to redistribute; see licensing below.

## Licensing

- **audio.cpp** (engine): Apache-2.0, Copyright 2026 ShugoAI LLC. Redistribution is permitted with the license text kept.
- **Pocket TTS** models: CC-BY-4.0 (Kyutai). Attribution required.
- **LibriTTS-R** reference clips: CC BY 4.0, as recorded in the source comment. Attribution required. Authorship should be confirmed against the dataset's own page before the attribution text is finalized.
- **Piper `en_US-lessac-medium`**: **Not cleared for commercial use.** The upstream table marks the license "Unclear". The voice's model card points to the Lessac Blizzard 2013 dataset license, which allows non-commercial use only. This needs an owner or legal decision before the voice is offered in a commercial distribution.
- **eSpeak-ng data**: used by Kokoro, Piper and others. eSpeak-ng is believed to be GPL-3.0 licensed, which would impose copyleft obligations on redistribution. This is not confirmed from source and needs legal review before any mirror is created.

## Distribution decision

The engine and clips remain downloaded from the upstream release. The downloads are pinned and verified, and the upstream license permits redistribution, so this is a legitimate dependency. A VENATOR-controlled mirror is not created yet, because the eSpeak-ng data licensing is unresolved. Mirroring the data before that question is answered could make VENATOR distribute GPL-covered files.

Speech functionality is unchanged by this document.
