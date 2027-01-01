import { createApp } from "vue";
import { createPinia } from "pinia";
import router from "./router";
import App from "./App.vue";

import "./assets/main.css";

const app = createApp(App);

// Global error handler
app.config.errorHandler = (err, instance, info) => {
  console.error('Global Vue Error:', err, info);
  // Could send to error tracking service here
};

app.use(createPinia());
app.use(router);
app.mount("#app");