import { render } from "preact";
import { App } from "./app";
import "./styles.css";
import { tg } from "./telegram";
import { watchVersion } from "./version";

tg?.ready();
tg?.expand();
render(<App />, document.getElementById("app")!);
watchVersion();
