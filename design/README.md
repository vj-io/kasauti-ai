# Design

**Thesis.** Put what an agent remembers beside what the document says, and let the reader see which streak is gold.

**Subject.** A *kasauti* is a touchstone: a slab of black stone. A goldsmith rubs a metal on it, puts acid
on the streak, and watches. True gold stays. Everything else dissolves.

**Style chosen.** The grammar of an archivist's light table (from the Opuscar *Archive Light Table* brief):
cool even light, sheets of paper with cut edges, one dark object on them. Interface controls, sizes and
behaviour follow Apple's Human Interface Guidelines. Styles rejected: hologram and HUD looks (they
decorate instead of showing evidence), newspaper and cream-paper looks (common defaults), Mughal and
royal sets (they turn an Indian name into costume).

**The one bold element.** The touchstone slab. Each remembered fact is a streak. On the acid test,
unsupported streaks dissolve once. Everything around it stays quiet.

## Rules
- Two voices. Anek is the interface and what memory claims. STIX Two Text is only for words quoted from a document.
- Stone holds memory; paper holds documents. Never swap them.
- A verdict always has its mark and its word (`VERDICTS` in core). Colour is third.
- Gold means supported. It is never decoration, and never a button.
- Sentence case. No all-caps labels, no eyebrow labels, no numbered markers unless the content is a sequence, no arrows appended to links.
- One orchestrated motion per page, at most. Under `prefers-reduced-motion` it is replaced by the end state.
- Targets are at least 44 by 44 px. Focus is always visible. Layout holds from 320 px and at 200% text.
- Numbers use tabular figures and are read from data, never typed.
