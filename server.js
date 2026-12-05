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

function formatMetSymbol(symbolCode) {
  if (!symbolCode) return "Clear sky";
  const text = symbolCode.split("_")[0];
  if (text === "clearsky") return "Clear sky";
  if (text === "fair" || text === "partlycloudy") return "Partly cloudy";
  if (text === "cloudy") return "Cloudy";
  if (text === "fog") return "Foggy";
  if (text.includes("thunder")) return "Thunderstorm";
  if (text.includes("snow") || text.includes("sleet")) return "Snowy";
  if (text.includes("rain")) return "Rainy";
  return "Clear sky";
}

async function fetchWeatherReport(place) {
  const weatherURL =
    "https://api.open-meteo.com/v1/forecast?latitude=" +
    encodeURIComponent(place.latitude) +
    "&longitude=" +
    encodeURIComponent(place.longitude) +
    "&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m&timezone=auto";

  try {
    const weatherResponse = await fetch(weatherURL, {
      headers: { "User-Agent": "WeatherStationSystem/1.0" }
    });

    if (weatherResponse.ok) {
      const weatherData = await weatherResponse.json();
      const current = weatherData.current;
      return {
        temperature: current.temperature_2m,
        humidity: current.relative_humidity_2m,
        condition: weatherCondition(current.weather_code),
        windSpeed: current.wind_speed_10m,
        updatedTime: current.time.replace("T", " ") + " (" + weatherData.timezone + ")",
        source: "Open-Meteo"
      };
    }

    console.error("Open-Meteo Forecast Status:", weatherResponse.status);
  } catch (err) {
    console.error("Open-Meteo Forecast Error:", err.message);
  }

  const metURL =
    "https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=" +
    encodeURIComponent(Number(place.latitude).toFixed(4)) +
    "&lon=" +
    encodeURIComponent(Number(place.longitude).toFixed(4));

  const metResponse = await fetch(metURL, {
    headers: { "User-Agent": "WeatherStationSystem/1.0 (student-project)" }
  });

  if (!metResponse.ok) {
    throw new Error("Weather service unavailable (Status " + metResponse.status + ")");
  }

  const metData = await metResponse.json();
  const item = metData.properties.timeseries[0];
  const details = item.data.instant.details;
  const symbol =
    item.data.next_1_hours &&
    item.data.next_1_hours.summary &&
    item.data.next_1_hours.summary.symbol_code;

  return {
    temperature: details.air_temperature,
    humidity: Math.round(details.relative_humidity),
    condition: formatMetSymbol(symbol),
    windSpeed: (details.wind_speed * 3.6).toFixed(1),
    updatedTime: item.time.replace("T", " ").replace("Z", " UTC"),
    source: "MET Norway"
  };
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

    const geoResponse = await fetch(geoURL, {
      headers: { "User-Agent": "WeatherStationSystem/1.0" }
    });
    if (!geoResponse.ok) {
      throw new Error("Location search failed (Status " + geoResponse.status + ")");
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
    const report = await fetchWeatherReport(place);
    const locationName = place.name + (place.country ? ", " + place.country : "");

    const weatherPage = buildPage(
      "Weather Report - " + locationName,
      "<h1>Weather Information</h1>" +
        '<p class="subtitle">Live weather report for <strong>' + escapeHtml(locationName) + "</strong></p>" +
        '<div class="alert alert-success">Weather loaded successfully!</div>' +
        '<table class="details-table">' +
        "  <tr><th>Location</th><td>" + escapeHtml(locationName) + "</td></tr>" +
        "  <tr><th>Temperature</th><td>" + escapeHtml(report.temperature) + " °C</td></tr>" +
        "  <tr><th>Humidity</th><td>" + escapeHtml(report.humidity) + "%</td></tr>" +
        "  <tr><th>Condition</th><td>" + escapeHtml(report.condition) + "</td></tr>" +
        "  <tr><th>Wind Speed</th><td>" + escapeHtml(report.windSpeed) + " km/h</td></tr>" +
        "  <tr><th>Weather Time</th><td>" + escapeHtml(report.updatedTime) + "</td></tr>" +
        "</table>" +
        '<p class="subtitle">Weather data by ' + escapeHtml(report.source) + "</p>" +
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
