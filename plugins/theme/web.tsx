import { defineFacet } from "@earendil-works/pi-roam/v1";
import { pageHold, useMe } from "@earendil-works/pi-roam/v1/web";
import { useLayoutEffect } from "react";
import styles from "./type.module.css";

function Typography() {
	const me = useMe();
	const active = me?.kind === "person" && me.person === "01a2aeaa-3fba-7070-bda9-48ee58a451e6";
	useLayoutEffect(() => {
		if (!active) return;
		const root = document.documentElement;
		root.classList.add(styles.active);
		return () => root.classList.remove(styles.active);
	}, [active]);
	return null;
}
export default defineFacet((_host, self) => pageHold(self, Typography));
