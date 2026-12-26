import React from "react";
import ReactDOM from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@/index.css";
import "@/styles/phone.css";
import "@/styles/agent.css";
import "@/styles/forms.css";
import App from "@/App";
import { setUpInstall } from "@/utils/installApp";

setUpInstall();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 60_000,
      refetchOnWindowFocus: false,
    },
  },
});

const root = ReactDOM.createRoot(document.getElementById("root"));
// StrictMode disabled: double-mount was remounting login and wiping typed credentials
root.render(
  <QueryClientProvider client={queryClient}>
    <App />
  </QueryClientProvider>,
);
