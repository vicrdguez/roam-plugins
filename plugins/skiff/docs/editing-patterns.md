# Editing patterns

Scan a draft for these patterns, then rewrite. Preserve the meaning and match the intended tone. One instance may be fine. A cluster makes the reader stop trusting the text.

## Empty content

- **Superficial "-ing" phrases.** "Highlighting...", "ensuring...", "reflecting...", "showcasing...". Delete the phrase or replace it with a fact and its source.
- **Vague attributions.** "Experts believe", "industry reports suggest", "some critics argue". Name the source or delete the claim.
- **Generic conclusions.** "The future looks bright." State a specific plan or fact, or stop.
- **Feeling instead of mechanism.** "The database stays close at hand", "types that follow your schema". Name the mechanism or a number: "a column rename fails the build". Ask what the sentence tells the reader to do or know, then write that. If there is no answer, cut it.

## Inflated words

- **Common machine vocabulary.** Additionally, crucial, delve, enduring, enhance, foster, garner, interplay, intricate, landscape, pivotal, showcase, tapestry, testament, underscore, vibrant. Use plain words.
- **Fancy ways to say "is".** "Serves as", "stands as", "boasts", "features". Say "is" or "has".
- **Fancy synonyms.** "Utilize" and "leverage" become "use". "Facilitate" becomes "help". "Numerous" becomes "many". "In the event that" becomes "if".
- **Abstract metaphor nouns.** Substrate, wedge, vector, locus, vantage, nexus, surface, bedrock, scaffolding, modality, paradigm, ratchet, endgame, north star, flywheel. These sound technical but usually hide a concrete word. "Substrate" is "base". "Endgame" is "the last phase". "A ratchet" is "a limit that only tightens". Keep a term that is the mechanism's real name in the code.
- **Adverbs holding up weak verbs.** "Runs quickly" becomes "is fast" or the number. "Significantly improves" becomes the measured change.

## Mechanical shapes

- **"Not just X, but Y."** State the point directly.
- **Rule of three.** Do not force ideas into groups of three. Use the natural number.
- **Synonym cycling.** Protagonist, main character, central figure and hero in one paragraph. Pick one and repeat it.
- **False ranges.** "From X to Y" where X and Y are not on one scale. List the topics.
- **Mannered prose.** Aphorisms ("wire it or delete it"), fragments for effect, personified code ("the plan holds it"), figurative verbs ("rides along"). "A dial worth turning" becomes "a parameter worth varying". Say what you mean.
- **Every sentence clipped short.** Join a fact to its condition or consequence. Vary the length.

## Punctuation and formatting

- **Em dashes.** Avoid them. End the sentence or use a comma. Do not substitute an en dash, a hyphen or parentheses.
- **Colons as connectors.** A colon before a list or example is fine. "If you're coming from traditional automation: instead of registering event handlers, you describe conditions" gains nothing from its colon. Write "Describing when the scheduler should fire works best as plain English."
- **Boldface everywhere.** Do not bold every proper noun or acronym.
- **Labels that restate the line.** "**Performance:** Performance improved..." should be prose. A bold lead-in is fine when it names the item and new detail follows: "**Schema in TypeScript.** Tables live in one file."
- **Title case headings, decorative emoji and curly quotes.** Use sentence case, no emoji and straight quotes.

## Conversation residue

- **Chatbot phrases.** "I hope this helps!", "Let me know if...", "Certainly!", "Found the smoking gun!" Remove them.
- **Flattery.** "Great question! You're absolutely right!" Respond to the content.

## Filler and hedging

- **Filler.** "In order to" becomes "to". "Due to the fact that" becomes "because". Delete "It is important to note that".
- **Stacked hedges.** "Could potentially possibly be argued that it might" becomes "may". Keep one hedge where the uncertainty is real, and say what it depends on.

## Density

- **Overloaded sentences.** If the reader has to backtrack, break the sentence in two or drop a clause.
- **Hidden actors.** "Queries are validated" becomes "the compiler validates queries". "The file is parsed by the loader" becomes "the loader parses the file".
- **Over-compression.** Dropped articles, missing verbs, arrows and private abbreviations make the reader decode instead of read. "Parser rejects bad date → exit 2, no write" becomes "The parser rejects a bad date, exits with code 2 and writes nothing."

Compression is the mistake to watch for after a round of cutting. Read the result as someone who was not there when the work happened.
