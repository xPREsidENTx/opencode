const fs = require("node:fs")
const path = require("node:path")
const express = require("express")
const helmet = require("helmet")
const cors = require("cors")
const dotenv = require("dotenv")
const morgan = require("morgan")
const winston = require("winston")

dotenv.config()

const logDir = path.join(process.cwd(), "logs")
if (!fs.existsSync(logDir)) fs.mkdirSync(logDir, { recursive: true })

const logger = winston.createLogger({
  level: process.env.LOG_LEVEL || "info",
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.errors({ stack: true }),
    winston.format.json()
  ),
  defaultMeta: { service: "aws-ec2-production-app" },
  transports: [
    new winston.transports.Console({
      format: winston.format.combine(winston.format.colorize(), winston.format.simple()),
    }),
    new winston.transports.File({ filename: path.join(logDir, "error.log"), level: "error" }),
    new winston.transports.File({ filename: path.join(logDir, "combined.log") }),
  ],
})

const app = express()
app.disable("x-powered-by")
app.use(helmet())
app.use(cors({ origin: process.env.CORS_ORIGIN || "*" }))
app.use(express.json({ limit: "1mb" }))
app.use(
  morgan("combined", {
    stream: {
      write: (line) => logger.info(line.trim()),
    },
  })
)
app.use(express.static(path.join(process.cwd(), "public")))

app.get("/health", (_req, res) => {
  res.status(200).json({
    status: "ok",
    uptime: process.uptime(),
    now: new Date().toISOString(),
    env: process.env.NODE_ENV || "development",
  })
})

app.get("/", (_req, res) => {
  res.sendFile(path.join(process.cwd(), "public", "index.html"))
})

app.get("/boom", () => {
  throw new Error("Intentional crash route for error handling verification")
})

app.use((req, res) => {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` })
})

app.use((err, req, res, _next) => {
  logger.error("Unhandled error", {
    msg: err.message,
    stack: err.stack,
    method: req.method,
    path: req.originalUrl,
    ip: req.ip,
  })
  const msg = process.env.NODE_ENV === "production" ? "Internal server error" : err.message
  res.status(500).json({ error: msg })
})

const port = Number(process.env.PORT || 3000)
app.listen(port, () => {
  logger.info(`Server running on port ${port}`)
})
