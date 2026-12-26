---
name: presentation
description: Use for any presentation, pitch deck, slides or talk, new or reworked, before writing a single slide. The brief, the story, designed 16:9 slides that open in the browser, a PDF of them, and a check of every slide by eye.
---

# Presentations

A presentation is designed slides that someone shows or sends. An outline, a document or a list of links is not one.

## 1. The brief

Read all the project has: uploads, documents, earlier decks, the site, brand files, earlier messages. Then settle:

- **Audience:** who sees it, what they already believe and what they doubt.
- **Action:** the one thing they should do after it.
- **Setting:** shown by a speaker, who explains it, or sent and read alone, so that each slide explains itself.
- **Takeaway:** the sentence they should repeat to someone else.
- **Proof:** the numbers, quotes, screenshots and photos that exist, each with its source.
- **Look:** logo, colours, fonts, decks the owner likes.
- **Length and language.**

Ask what you could not find and what would change the deck, in one questionnaire, each question with the answer you assume. Go on with those answers. When facts are missing, find them first with the `research` skill.

## 2. The story

1. List what this audience will ask, hardest first. The first three get their answer on a slide, not in an appendix.
2. Think of three different openings, such as one person's moment, a number that surprises, or the product doing its job. Take the one this audience feels within ten seconds.
3. Write only the headlines, each a full claim: “Watering stops when the grant ends”, not “Problem”. Read alone and in order, they must tell the whole story.
4. Remove every slide nobody would miss. Method and detail go to an appendix.

| Deck for | It must answer |
|---|---|
| Investors | Who has the problem and what it costs them, why now, what the product does (shown), proof that people want it, how it earns, how big it gets, why not the alternatives, why this team, what the money buys and by when |
| Customers | Their problem in their words, what is different afterwards, how it works, proof from someone like them, the price and the first step |
| A decision | What is to be decided, what you recommend, the options side by side, cost and risk, what happens if nothing is done |
| A talk | One idea, a story that needs it, one example built step by step, what to do tomorrow |

Missing proof is a finding for the owner, not a gap to fill. Never invent a number, a customer, a quote or a logo. Call an example an example and a plan a plan.

## 3. The design

- Take one visual idea from the subject and carry it through every slide. Type, colours and the kind of pictures follow from it. The template's look is a placeholder, never the design.
- One point per slide. The headline says it and the rest shows it.
- Show the real thing: the product's screen, a photo, a chart of real numbers, a diagram of the mechanism, a before and after. Icons and stock photos show nothing.
- Change the layout with the content: a full picture, one large number, a comparison, a sequence, a quote. The same layout three times in a row reads as a document.
- On the 1920 × 1080 canvas: headlines 72–120 px, text at least 32 px, labels at least 24 px, strong contrast, also over pictures.
- A chart has one message: label the lines themselves, give the one that matters the accent colour and name the source.
- About 40 words at most on a slide that is shown, 80 on one that is sent.

## 4. The slides

Copy `deck.html` from this skill's folder to `presentation/index.html` in the project. Keep pictures and font files beside it with relative paths, so it looks the same offline. Each slide is one `<section class="slide">`. The script in it handles scaling, arrow keys, taps, swipes, full screen (F) and printing.

If the owner has to edit the deck in PowerPoint or Keynote, also make a .pptx with real text and shapes, not pictures of slides.

## 5. The check

```sh
bun <skill folder>/render.ts presentation/index.html
```

It writes `presentation/deck.pdf` and a picture of every slide in `presentation/.check` (never committed), and names text that leaves a slide, is cut off or is too small. Then open **every** picture with view_image and ask:

- What does it say within three seconds, and is that the headline?
- What would the toughest person in the audience object to?
- Is anything cramped, misaligned, cut, hard to read, or the same as the slide before?

Fix, render and look again until there is nothing left to fix. Then open the deck and the PDF at the address the owner will use.

## 6. The reply

The link that opens the slides, the link to the PDF, the deck's weakest point and the proof that would fix it.
