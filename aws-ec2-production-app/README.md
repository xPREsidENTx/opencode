# Production-Ready Full-Stack App (Node.js + Express + Docker + AWS)

This project is a lightweight full-stack web app designed for deployment on AWS EC2 with Docker, ALB, Auto Scaling, CloudWatch, and HTTPS.

## Project Structure

```txt
aws-ec2-production-app/
├── src/
│   └── server.js
├── public/
│   ├── index.html
│   └── styles.css
├── .env.example
├── .dockerignore
├── Dockerfile
├── docker-compose.yml
├── ecosystem.config.js
└── package.json
```

---

## STEP 1 — Full Project Created

### Features included
- Home page (`/`)
- Health API (`/health`)
- JSON API + static files
- Structured logging
- `.env` support
- Docker + docker-compose support

### Run locally

```bash
cp .env.example .env
npm install
npm run start
```

App will run on `http://localhost:3000`.

---

## STEP 2 — Production Improvements Added

### 1) Proper error handling
- 404 handler for unknown routes.
- Centralized Express error middleware for unhandled runtime errors.
- Production mode hides internal stack details from clients.

### 2) Logging with Winston
- Console logging for runtime visibility.
- File logging (`logs/error.log` and `logs/combined.log`) for audit/debug.
- HTTP request logs from Morgan routed into Winston.

### 3) Security best practices
- `helmet` sets secure HTTP headers.
- `cors` enabled and configurable with `CORS_ORIGIN`.
- `x-powered-by` header disabled.
- Request body size limited to `1mb`.

### 4) Environment config
- `dotenv` loads `.env` values.
- Runtime-configurable values: `PORT`, `NODE_ENV`, `LOG_LEVEL`, `CORS_ORIGIN`.

### 5) Process manager (PM2)
- `ecosystem.config.js` configured for cluster mode.
- Auto-restart and memory limit (`max_memory_restart`) included.

Run with PM2:

```bash
npm install -g pm2
npm run start:pm2
```

---

## STEP 3 — Production-Grade Docker Setup

### Why this setup is production-friendly
- Uses `node:20-alpine` for small image size.
- Uses multi-stage build to separate dependency install from runtime stage.
- Copies only required runtime files.
- Exposes and runs on port `3000`.

### Build and run with Docker

```bash
docker build -t aws-ec2-production-app:1.0.0 .
docker run -d --name web -p 3000:3000 --env-file .env aws-ec2-production-app:1.0.0
```

### Local testing with docker-compose

```bash
docker compose up --build -d
docker compose ps
curl http://localhost:3000/health
```

---

## STEP 4 — AWS EC2 Deployment (t2.micro)

## A) Create EC2 instance
1. Open AWS Console → EC2 → Launch instance.
2. Name: `express-prod-web`.
3. AMI: **Ubuntu 22.04 LTS**.
4. Instance type: **t2.micro**.
5. Create/select key pair.
6. Security group inbound:
   - SSH `22` from **your IP**
   - HTTP `80` from `0.0.0.0/0`
   - (Optional) Custom TCP `3000` from your IP for direct testing.

## B) Connect to EC2

```bash
ssh -i /path/to/key.pem ubuntu@<EC2_PUBLIC_IP>
```

## C) Install Docker on EC2

```bash
sudo apt update
sudo apt install -y ca-certificates curl gnupg
sudo install -m 0755 -d /etc/apt/keyrings
curl -fsSL https://download.docker.com/linux/ubuntu/gpg | sudo gpg --dearmor -o /etc/apt/keyrings/docker.gpg
sudo chmod a+r /etc/apt/keyrings/docker.gpg
echo \
  "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/ubuntu \
  $(. /etc/os-release && echo $VERSION_CODENAME) stable" | sudo tee /etc/apt/sources.list.d/docker.list > /dev/null
sudo apt update
sudo apt install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
sudo usermod -aG docker $USER
newgrp docker
```

## D) Pull and run container

If image is pushed to Docker Hub:

```bash
docker login
docker pull <dockerhub_user>/aws-ec2-production-app:1.0.0
docker run -d --name web --restart unless-stopped -p 80:3000 \
  -e NODE_ENV=production -e PORT=3000 <dockerhub_user>/aws-ec2-production-app:1.0.0
```

Verify:

```bash
curl http://localhost/health
```

---

## STEP 5 — Application Load Balancer (ALB)

1. EC2 → Target Groups → Create target group.
   - Type: Instances
   - Protocol: HTTP, Port: 80
   - Health check path: `/health`
2. Register EC2 instance(s) in target group.
3. EC2 → Load Balancers → Create ALB.
   - Scheme: Internet-facing
   - Listener: HTTP:80
   - Select at least 2 public subnets.
   - Attach security group allowing HTTP 80.
4. In listener rules, forward traffic to your target group.

### Traffic flow
Client request → ALB listener (`:80`) → target group → healthy EC2 instance (`:80`) → Docker container (`:3000`).
ALB continuously checks `/health`; unhealthy targets are removed until healthy again.

---

## STEP 6 — Auto Scaling (main)

## A) Launch template
- EC2 → Launch Templates → Create launch template.
- Use same AMI and t2.micro.
- Add user data to start Docker container on boot.

Example user data:

```bash
#!/bin/bash
apt update -y
apt install -y docker.io
systemctl enable docker
systemctl start docker
docker pull <dockerhub_user>/aws-ec2-production-app:1.0.0
docker run -d --name web --restart unless-stopped -p 80:3000 \
  -e NODE_ENV=production -e PORT=3000 <dockerhub_user>/aws-ec2-production-app:1.0.0
```

## B) Auto Scaling Group (ASG)
- EC2 → Auto Scaling Groups → Create.
- Choose launch template.
- Select VPC + at least 2 subnets.
- Attach to existing ALB target group.
- Set desired/min/max capacities (example: min=2, desired=2, max=6).

## C) Scaling policy
- Add target tracking policy:
  - Metric: Average CPU utilization
  - Target value: `70%`

### How scaling works
- If average CPU > 70%, ASG adds instances (scale out).
- If average CPU stays below target, ASG terminates extra instances (scale in) while respecting minimum capacity.
- New instances auto-register in target group, then ALB starts routing traffic once health checks pass.

---

## STEP 7 — Monitoring with CloudWatch

### 1) CPU metrics
- Open CloudWatch → Metrics → EC2/AutoScaling.
- Track `CPUUtilization` per instance and ASG average.

### 2) Logs monitoring
- Option A: Use CloudWatch Agent on EC2 to ship container logs.
- Option B: Use Docker log driver `awslogs`.

Example docker run logs config:

```bash
docker run -d --name web -p 80:3000 \
  --log-driver=awslogs \
  --log-opt awslogs-region=<region> \
  --log-opt awslogs-group=/apps/aws-ec2-production-app \
  --log-opt awslogs-stream=web \
  <dockerhub_user>/aws-ec2-production-app:1.0.0
```

### 3) Alerts
Create CloudWatch alarms:
- Alarm 1: CPUUtilization > 70% for 5 minutes.
- Alarm 2: UnHealthyHostCount >= 1 on ALB target group.
- Alarm action: send to SNS email.

### How to interpret
- Sustained high CPU + rising latency means scale-out needed.
- Frequent unhealthy hosts suggests app crashes, bad deploys, or security/network misconfig.
- Log spikes around 5xx errors help correlate root causes.

---

## STEP 8 — Add HTTPS (ACM + ALB)

1. AWS Certificate Manager → Request public certificate for your domain (e.g., `app.example.com`).
2. Validate via DNS (recommended).
3. ALB → Listeners → Add HTTPS listener on `443`.
4. Attach ACM certificate.
5. Add HTTP `:80` redirect rule to HTTPS `:443`.

### Why HTTPS matters
- Encrypts traffic in transit.
- Prevents credential/token snooping.
- Improves trust and meets modern browser/security expectations.

---

## STEP 9 — Final Polish (Resume-ready)

## Architecture diagram description
Use this architecture in diagrams:
- Route53 (optional) → ALB (HTTPS) → Target Group → ASG (EC2 instances across 2 AZs) → Dockerized Express app.
- CloudWatch + SNS for monitoring and alerting.
- ACM for TLS certificate management.

## Key features summary
- Production-ready Express API + static frontend.
- Hardened middleware (`helmet`, CORS, centralized error handling).
- Structured logging (Winston + request logs).
- Dockerized deployment optimized for EC2.
- Load balancing, health checks, and autoscaling ready.
- CloudWatch metrics/log alerts and HTTPS support.

## GitHub README section you can reuse
- **Overview:** Lightweight full-stack app deployable on AWS.
- **Stack:** Node.js, Express, Docker, ALB, ASG, CloudWatch, ACM.
- **Reliability:** Health checks, auto-restart, horizontal scaling.
- **Security:** Helmet, CORS control, HTTPS termination at ALB.
- **Operations:** Structured logs + metrics + alerts.

## Resume bullet points (Germany-ready, impact style)
- Built and deployed a production-grade containerized Node.js/Express web service on AWS EC2 with ALB, Auto Scaling, and CloudWatch monitoring.
- Designed health-aware traffic routing with `/health` checks and improved service availability through self-healing instance replacement.
- Implemented secure-by-default controls (Helmet, CORS policy, HTTPS via ACM) aligned with cloud security best practices.
- Reduced deployment friction by standardizing runtime with Docker and infrastructure rollout runbooks for reproducible environments.

---

## Quick Commands Reference

```bash
# local
cp .env.example .env
npm install
npm run start

# docker local
docker compose up --build -d
curl http://localhost:3000/health

# pm2
npm install -g pm2
npm run start:pm2
```
