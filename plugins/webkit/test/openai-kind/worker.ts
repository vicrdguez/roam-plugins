// As the providers plugin's own worker does for each of its kinds.
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { builtInKindOf } from "@earendil-works/pi-roam/v1/providers";
import { lazyKindHarness } from "@earendil-works/pi-roam/v1/worker/harness";

export default defineFacet((_host, self) => {
	const OpenAI = builtInKindOf("openai")!;
	lazyKindHarness(self, OpenAI.name, () => OpenAI);
});
