import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { navigate } from "wouter/use-browser-location";
import { keepFresh } from "./lib/freshness";
import { startPwa } from "./lib/pwa";

startPwa(() => navigate("/notifications"));
keepFresh();

createRoot(document.getElementById("root")!).render(<App />);
