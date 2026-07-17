# Stress Test Deck
## Validating renderer fixes · 2026

---

# Agenda

---

# Intro Paragraph Then List

This is an introductory paragraph that explains the section below and should
stay on the same slide as the bullet list that follows it, without being
split into its own slide.

- First point with **bold** and *italic*
- Second point with `inline code`
- Third point referencing $\alpha_i^2$ and $\sqrt{x}$ and $x_1 + x_2 \leq y$

---

# Flowchart Diagram

```mermaid
flowchart LR
  Client["Web / Mobile"] --> Gateway["API Gateway"]
  Gateway --> Auth["Auth Service"]
  Gateway --> Core["Core API"]
  Core --> Cache["Redis Cache"]
  Core --> DB["PostgreSQL"]
```

A short caption paragraph after the diagram that must not be dropped.

---

# Sequence Diagram

```mermaid
sequenceDiagram
  participant U as User
  participant A as API
  participant D as DB
  U->>A: Request
  A->>D: Query
  D-->>A: Rows
  A-->>U: Response
```

---

# Pie Chart

```mermaid
pie title Traffic Sources
  "Organic" : 42
  "Paid" : 28
  "Referral" : 18
  "Direct" : 12
```

---

# Class Diagram

```mermaid
classDiagram
  class Animal {
    +String name
    +move()
  }
  class Dog {
    +bark()
  }
  Animal <|-- Dog
```

---

# State Diagram

```mermaid
stateDiagram-v2
  [*] --> Idle
  Idle --> Running: start
  Running --> Idle: stop
  Running --> [*]
```

---

# Big Table

| Model       | Latency P50 | Latency P99 | Throughput (req/s) | Cost per 1M tokens |
|-------------|-------------|-------------|--------------------|--------------------|
| GPT-4o      | 380ms       | 1,240ms     | 120                | $5.00              |
| Claude 3.5  | 290ms       | 980ms       | 180                | $3.00              |
| Gemini Pro  | 310ms       | 1,050ms     | 160                | $3.50              |
| Llama 3 70B | 210ms       | 720ms       | 240                | $0.90              |
| Row 6       | 1ms         | 2ms         | 3                  | $4                 |
| Row 7       | 1ms         | 2ms         | 3                  | $4                 |
| Row 8       | 1ms         | 2ms         | 3                  | $4                 |
| Row 9       | 1ms         | 2ms         | 3                  | $4                 |
| Row 10      | 1ms         | 2ms         | 3                  | $4                 |
| Row 11      | 1ms         | 2ms         | 3                  | $4                 |
| Row 12      | 1ms         | 2ms         | 3                  | $4                 |
| Row 13      | 1ms         | 2ms         | 3                  | $4                 |

---

# Long Overflow List

- Item 1 with a decent amount of descriptive text to test wrapping behavior
- Item 2 with a decent amount of descriptive text to test wrapping behavior
- Item 3 with a decent amount of descriptive text to test wrapping behavior
- Item 4 with a decent amount of descriptive text to test wrapping behavior
- Item 5 with a decent amount of descriptive text to test wrapping behavior
- Item 6 with a decent amount of descriptive text to test wrapping behavior
- Item 7 with a decent amount of descriptive text to test wrapping behavior
- Item 8 with a decent amount of descriptive text to test wrapping behavior
- Item 9 with a decent amount of descriptive text to test wrapping behavior
- Item 10 with a decent amount of descriptive text to test wrapping behavior
- Item 11 with a decent amount of descriptive text to test wrapping behavior
- Item 12 with a decent amount of descriptive text to test wrapping behavior

---

# Display Math

$$P(w_t | w_{<t}) = \frac{\exp(z_{w_t} / T)}{\sum_{w} \exp(z_w / T)}$$

Where $T$ is temperature and $z_w$ are logits.

---

# Long Code Block

```python
import asyncio

async def a(): pass
async def b(): pass
async def c(): pass
async def d(): pass
async def e(): pass
async def f(): pass
async def g(): pass
async def h(): pass
async def i(): pass
async def j(): pass
async def k(): pass
async def l(): pass
async def m(): pass
async def n(): pass
async def o(): pass
async def p(): pass
async def q(): pass
async def r(): pass
async def s(): pass
async def t(): pass
```

---

# Callouts

:::info
Informational message.
:::

:::warning
Watch out.
:::

:::success
It worked.
:::

:::danger
Critical alert.
:::

---

# Quote Slide

> The best inference call is the one you never make.

---

# Thank You
