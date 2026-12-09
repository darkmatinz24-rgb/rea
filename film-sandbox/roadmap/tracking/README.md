# Smart Visual Tracking — Phase 2: Facial and Rig-Anchor Tracking

**Status:** Design only; depends on verified Phase 1 and shared target/anchor contract.

Discover candidate head, neck, eye, jaw and facial anchors from rig metadata; report availability/confidence rather than assuming universal names; allow per-shot head/face-center/eye/selected anchor; maintain close-up headroom; smooth animation changes; fallback to Phase 1 bounds for missing anchors/non-humanoid rigs.

**Exclusions:** no facial recognition, identity/emotion inference, facial animation generation or cloud processing.

**Acceptance:** supported rig fixtures work; missing anchors diagnosed; anchors stable during animation; seamless Phase 1 fallback; no per-frame full-rig scans; manual camera and REC priority retained.