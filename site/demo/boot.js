/* The chosen theme, set before the page is drawn. */
{ let t = ""; try { t = JSON.parse(localStorage.getItem("lai.theme")); } catch {} if (t) document.documentElement.dataset.theme = t; }
