# Introduction to Artificial Intelligence
A one-module crash course: concepts, foundations, and responsible use

---

## Agenda

- What is AI?
- Machine Learning Foundations
- Neural Networks
- AI in Practice
- Risks & Responsible AI
- Summary & Next Steps

---

# What Is AI?

---

## Defining AI

Artificial intelligence is the field of building systems that perform
tasks which normally require human intelligence — perception, language,
reasoning, and decision-making.

:::info
"AI" is an umbrella term. Most of what ships in products today is
**machine learning**: systems that improve at a task from data, rather
than from hand-written rules.
:::

:::notes
Open with a plain-language definition before any math shows up — the
goal of this slide is a shared vocabulary, not precision.
:::

---

## The Major Subfields

:::grid cols=4
### Machine Learning

Learns patterns from data instead of explicit rules.

---

### Natural Language Processing

Understands and generates human language.

---

### Computer Vision

Interprets images and video.

---

### Robotics

Perceives and acts in the physical world.
:::

---

# Machine Learning Foundations

---

## Two Core Learning Styles

:::columns weights="1,1"
### Supervised learning

- Trains on labeled examples (input → known output)
- Learns a mapping to predict labels on new data
- Examples: spam detection, price prediction

---

### Unsupervised learning

- Trains on unlabeled data
- Finds structure — clusters, dimensions, patterns
- Examples: customer segmentation, anomaly detection
:::

---

## How Learning Is Measured

A model learns by minimizing a **loss function** — a number that scores
how wrong its predictions are, averaged over the training examples:

$$
L(\theta) = \frac{1}{n} \sum_{i=1}^{n} \left(y_i - f(x_i; \theta)\right)^2
$$

Training is the search for parameters $\theta$ that make $L(\theta)$ as
small as possible, usually via gradient descent.

---

## Gradient Descent, Step by Step

:::walkthrough python
```python
def gradient_descent(params, grad_fn, lr=0.01, steps=100):
    for _ in range(steps):
        grads = grad_fn(params)
        params = params - lr * grads
    return params
```
@1-1 Take the current parameters, a function to compute gradients, a
learning rate, and a step budget
@2-4 Repeat: compute the gradient of the loss, then nudge every
parameter a small step in the direction that reduces it
@5 Return the parameters once training is done
:::

---

# Neural Networks

---

## From Neurons to Networks

```mermaid
flowchart LR
  Input[Input layer] --> Hidden1[Hidden layer]
  Hidden1 --> Hidden2[Hidden layer]
  Hidden2 --> Output[Output layer]
```

Each connection carries a learned weight; each node applies a non-linear
activation function — this non-linearity is what lets networks approximate
far more than a straight line.

---

## Choosing an Architecture

:::table compact
| Architecture | Best for | Key idea |
|---|---|---:|
| CNN | Images | Local, shared filters |
| RNN / LSTM | Sequences | Carries a hidden state over time |
| Transformer | Language, long sequences | Attention over the whole input |
:::

---

## Model Size Has Grown Fast

:::chart bar title="Notable model parameter count (billions, log-scale trend)"
,Parameters (B)
2018,0.1
2019,1.5
2020,175
2022,540
2023,1000
:::

---

# AI in Practice

---

## Milestones

:::timeline
1956 The term "Artificial Intelligence" is coined at Dartmouth
1997 Deep Blue defeats a reigning world chess champion
2012 Deep learning wins ImageNet by a wide margin
2016 AlphaGo defeats a top Go player
2022 Large language models reach mainstream, everyday use
:::

---

## Quick Check

:::quiz
Which of these best describes supervised learning?
* Learning a mapping from labeled input-output examples
- Learning by trial and error with rewards
- Finding structure in unlabeled data
- Memorizing training examples exactly
:::

---

# Risks & Responsible AI

---

## What to Watch For

:::warning
Models trained on biased or unrepresentative data reproduce — and can
amplify — that bias in their predictions. Evaluate on real, diverse data
before trusting a result.
:::

:::danger
Never deploy a model into a decision that affects people (hiring,
lending, healthcare) without human review and a documented evaluation of
its error cases.
:::

:::success
Documenting a model's intended use, limitations, and evaluation results
before shipping is the single highest-leverage habit for using AI
responsibly.
:::

---

## Summary & Next Steps

:::columns weights="1,1"
### What we covered

- What AI and ML actually mean
- Supervised vs. unsupervised learning
- How training minimizes a loss function
- Core neural network architectures
- Key risks and responsible-use practices

---

### Try next

- Train a small model on a public dataset
- Read one paper behind a technique above
- Write down an intended use + limitations for any model you ship
:::

:::notes
Close by pointing back at the agenda slide — every bullet on this slide
maps to one earlier section. Leave time for questions.
:::
