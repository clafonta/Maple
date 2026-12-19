<script setup lang="ts">
import { RouterLink } from 'vue-router'
import LegalPage from '@/components/LegalPage.vue'
</script>

<template>
  <LegalPage title="Privacy" updated="December 19, 2026">
    <p>
      Maple is a simple flashcard app. This page explains what we keep about you, why, and who else
      handles it. The short version: we keep your phone number and the cards you write, we use them
      only to run Maple, and we don't sell or share them for advertising.
    </p>

    <h2>What we keep</h2>
    <ul>
      <li>
        <strong>Your phone number</strong>, to create your account and send you sign-in codes, plus
        when you joined and last signed in.
      </li>
      <li>
        <strong>What you make in Maple:</strong> your workspaces, decks and cards (including any
        images you add to them), and, for each card, how often you've missed it, so Study can show
        those cards first. Images are private to your account and are deleted with their card. When
        you upload an image, Amazon Rekognition (an AWS service) checks it for content Maple doesn't
        allow. AWS doesn't keep the images it checks or use them to improve its services.
      </li>
      <li>
        <strong>In your browser:</strong> your sign-in session and a few settings (light or dark
        theme, your study mode), so the next visit picks up where you left off. Maple uses no
        advertising or tracking cookies and no analytics.
      </li>
    </ul>

    <h2>Using Maple without an account</h2>
    <p>
      You can use Maple on one device without a phone number. Then your workspaces, decks, cards and
      images are saved only in that browser's storage; nothing is sent to Maple or AWS (except an
      answer you ask Maple to read aloud, below), and typed answers are checked on your device, not
      by Claude. Clearing the browser's data for Maple deletes them. If you later sign in, you can
      choose to move them into your account, and from then on they're kept as described above.
    </p>

    <h2>Text messages</h2>
    <p>
      We text your phone only to send sign-in codes you ask for, one message per request. Message
      and data rates may apply. We never send marketing texts, and we don't share your phone number
      or your consent to receive texts with anyone for their marketing.
    </p>

    <h2>Checking typed answers</h2>
    <p>
      When you study by typing, Maple may ask an AI model (Claude, from Anthropic, run on Amazon
      Bedrock) whether your answer means the same as the card's answer. Only that card's text and
      what you typed are sent, for that one check. Neither is stored by the check or used to train
      models.
    </p>

    <h2>Reading answers aloud</h2>
    <p>
      When you tap the speaker on a card, Maple sends that answer's text to its server, which has
      Amazon Polly (an AWS service) read it in a natural voice. The audio is kept, without anything
      linking it to you, so the same answer is ready next time for anyone who studies it. To limit
      how much reading one visitor can ask for, the server counts characters per internet address
      for a day, and deletes that count after two days. For languages Polly can't read, or when it
      can't be reached, your device reads the answer itself and nothing is sent.
    </p>

    <h2>Who handles your data</h2>
    <p>
      Maple runs on Amazon Web Services (AWS) in the United States: AWS stores your account and
      cards, sends the sign-in texts and runs the answer check. We don't sell your information or
      share it with anyone else, unless the law requires it.
    </p>

    <h2>Your choices</h2>
    <ul>
      <li>Edit or delete any card, deck or workspace at any time; deleting is permanent.</li>
      <li>Export your cards, with their images, from any deck or workspace.</li>
      <li>Sign out to remove your session from this browser.</li>
      <li>
        To delete your account and everything in it, email
        <a href="mailto:privacy@getmaple.cards">privacy@getmaple.cards</a> with the phone number on
        the account. We may text that number to make sure the request is yours.
      </li>
    </ul>

    <h2>Children</h2>
    <p>Maple isn't meant for children under 13, and we don't knowingly keep their information.</p>

    <h2>Contact</h2>
    <p>
      Questions about your privacy or your data: email
      <a href="mailto:privacy@getmaple.cards">privacy@getmaple.cards</a>.
    </p>

    <h2>Changes</h2>
    <p>
      If this page changes, we'll update the date at the top. See also our
      <RouterLink to="/terms">Terms</RouterLink>.
    </p>
  </LegalPage>
</template>
