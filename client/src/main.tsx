import { createRoot } from "react-dom/client";
import App from "./App";
import "./index.css";
import { navigate } from "wouter/use-browser-location";
import { startPwa } from "./lib/pwa";

startPwa(() => navigate("/notifications"));

createRoot(document.getElementById("root")!).render(<App />);
