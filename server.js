const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;

function loggerMiddleware(req, res, next) {
  console.log("[" + new Date().toLocaleTimeString() + "] " + req.method + " " + req.url);
  next();
}
app.use(loggerMiddleware);

app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "public")));

function escapeHtml(text) {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildPage(title, bodyContent) {
  return (
    "<!DOCTYPE html>" +
    '<html lang="en">' +
    "<head>" +
    '  <meta charset="UTF-8">' +
    '  <meta name="viewport" content="width=device-width, initial-scale=1.0">' +
    "  <title>" + escapeHtml(title) + "</title>" +
    '  <link rel="stylesheet" href="/style.css">' +
    "</head>" +
    "<body>" +
    '  <div class="container">' +
    bodyContent +
    "  </div>" +
    "</body>" +
    "</html>"
  );
}

function weatherCondition(code) {
  if (code === 0) return "Clear sky";
  if ([1, 2, 3].includes(code)) return "Partly cloudy";
  if ([45, 48].includes(code)) return "Foggy";
  if ([51, 53, 55, 56, 57].includes(code)) return "Drizzle";
  if ([61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return "Rainy";
  if ([71, 73, 75, 77, 85, 86].includes(code)) return "Snowy";
  if ([95, 96, 99].includes(code)) return "Thunderstorm";
  return "Unknown condition";
}

function renderErrorPage(title, heading, message, statusCode, res) {
  const errorPage = buildPage(
    title,
    "<h1>" + escapeHtml(heading) + "</h1>" +
      '<p class="subtitle">Please check your input and try again:</p>' +
      '<div class="alert alert-error">' +
      '<ul class="error-list"><li>' + escapeHtml(message) + "</li></ul>" +
      "</div>" +
      '<a href="/" class="btn-link">Back to Weather Search</a>'
  );
  return res.status(statusCode).send(errorPage);
}

async function handleWeatherSearch(rawCity, res, next) {
  const city = (rawCity || "").trim();

  if (!city) {
    return renderErrorPage(
      "Invalid City Input",
      "Weather Search Failed",
      "City name is required. Please enter a city name.",
      400,
      res
    );
  }

  if (city.length < 2) {
    return renderErrorPage(
      "Invalid City Input",
      "Weather Search Failed",
      "City name must contain at least 2 characters.",
      400,
      res
    );
  }

  if (!/^[a-zA-Z\s.-]+$/.test(city)) {
    return renderErrorPage(
      "Invalid City Input",
      "Weather Search Failed",
      "Please enter a valid city name using letters only.",
      400,
      res
    );
  }

  try {
    const geoURL =
      "https://geocoding-api.open-meteo.com/v1/search?name=" +
      encodeURIComponent(city) +
      "&count=1&language=en&format=json";

    const geoResponse = await fetch(geoURL);
    if (!geoResponse.ok) {
      throw new Error("Location search failed");
    }

    const geoData = await geoResponse.json();
    if (!geoData.results || geoData.results.length === 0) {
      return renderErrorPage(
        "City Not Found",
        "City Not Found",
        "City not found. Please try another name.",
        404,
        res
      );
    }

    const place = geoData.results[0];

    const weatherURL =
      "https://api.open-meteo.com/v1/forecast?latitude=" +
      encodeURIComponent(place.latitude) +
      "&longitude=" +
      encodeURIComponent(place.longitude) +
      "&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&timezone=auto";

    const weatherResponse = await fetch(weatherURL);
    if (!weatherResponse.ok) {
      throw new Error("Weather service unavailable");
    }

    const weatherData = await weatherResponse.json();
    const current = weatherData.current;

    const locationName = place.name + (place.country ? ", " + place.country : "");
    const updatedTime = current.time.replace("T", " ") + " (" + weatherData.timezone + ")";

    const weatherPage = buildPage(
      "Weather Report - " + locationName,
      "<h1>Weather Information</h1>" +
        '<p class="subtitle">Live weather report for <strong>' + escapeHtml(locationName) + "</strong></p>" +
        '<div class="alert alert-success">Weather loaded successfully!</div>' +
        '<table class="details-table">' +
        "  <tr><th>Location</th><td>" + escapeHtml(locationName) + "</td></tr>" +
        "  <tr><th>Temperature</th><td>" + escapeHtml(current.temperature_2m) + " °C</td></tr>" +
        "  <tr><th>Humidity</th><td>" + escapeHtml(current.relative_humidity_2m) + "%</td></tr>" +
        "  <tr><th>Condition</th><td>" + escapeHtml(weatherCondition(current.weather_code)) + "</td></tr>" +
        "  <tr><th>Wind Speed</th><td>" + escapeHtml(current.wind_speed_10m) + " km/h</td></tr>" +
        "  <tr><th>Weather Time</th><td>" + escapeHtml(updatedTime) + "</td></tr>" +
        "</table>" +
        '<p class="subtitle">Weather data by Open-Meteo</p>' +
        '<a href="/" class="btn-link">Search Another City</a>'
    );

    res.send(weatherPage);
  } catch (error) {
    next(error);
  }
}

app.get("/", function (req, res) {
  res.sendFile(path.join(__dirname, "public", "index.html"));
});

app.post("/weather", function (req, res, next) {
  handleWeatherSearch(req.body.city, res, next);
});

app.get("/weather", function (req, res, next) {
  if (!req.query.city) {
    return res.redirect("/");
  }
  handleWeatherSearch(req.query.city, res, next);
});

app.use(function (req, res) {
  const notFoundPage = buildPage(
    "404 - Page Not Found",
    "<h1>404 - Page Not Found</h1>" +
      '<p class="subtitle">The page <strong>' + escapeHtml(req.url) + "</strong> does not exist.</p>" +
      '<a href="/" class="btn-link">Go to Home Page</a>'
  );
  res.status(404).send(notFoundPage);
});

app.use(function (err, req, res, next) {
  console.error("Server Error:", err.message);
  const serverErrorPage = buildPage(
    "500 - Server Error",
    "<h1>500 - Internal Server Error</h1>" +
      '<p class="subtitle">Unable to fetch weather. Please try again later.</p>' +
      '<a href="/" class="btn-link">Go to Home Page</a>'
  );
  res.status(500).send(serverErrorPage);
});

app.listen(PORT, function () {
  console.log("Server is running at http://localhost:" + PORT);
});
