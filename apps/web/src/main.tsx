import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Phone } from "./Phone.tsx";
import { Tv } from "./Tv.tsx";
import "./styles.css";

const isTv = /^\/tv\/?$/.test(location.pathname);
createRoot(document.getElementById("root")!).render(<StrictMode>{isTv ? <Tv /> : <Phone />}</StrictMode>);
