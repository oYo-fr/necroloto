import { render } from "preact";
import { App } from "./app";
import "./styles.css";
import { tg } from "./telegram";

tg?.ready();
tg?.expand();
render(<App />, document.getElementById("app")!);
