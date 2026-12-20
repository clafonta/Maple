<script setup lang="ts">
import { RouterLink } from 'vue-router'
import LegalPage from '@/components/LegalPage.vue'
</script>

<template>
  <LegalPage title="Terms" updated="December 17, 2026">
    <p>
      These terms apply when you use Maple at getmaple.cards. By signing in, you agree to them. If
      you don't agree, please don't use Maple.
    </p>

    <h2>Your account</h2>
    <ul>
      <li>You sign in with a US mobile number that you own or are allowed to use.</li>
      <li>
        Keep your sign-in codes to yourself; you're responsible for what happens in your account.
      </li>
      <li>You must be at least 13 years old.</li>
    </ul>

    <h2>Text messages</h2>
    <p>
      Maple texts you a one-time code each time you ask to sign in. Message frequency depends on how
      often you sign in. Message and data rates may apply. Carriers aren't liable for delayed or
      undelivered messages. Reply HELP for help or STOP to stop receiving texts.
    </p>

    <h2>Your cards</h2>
    <p>
      What you write in Maple stays yours. You give us permission to store it and show it to you,
      only so Maple works. Don't use Maple to store anything unlawful, or anything you don't have
      the right to use.
    </p>

    <h2>Images</h2>
    <p>
      Images you add to cards are checked automatically when you upload them. Images can't show
      sexual or explicit content, graphic violence or gore, or hate symbols, and you need the right
      to use them. Images that don't pass the check are deleted right away. Anatomy, art and history
      images are fine as long as they aren't explicit or graphic.
    </p>

    <h2>Using Maple fairly</h2>
    <p>
      Don't try to break, overload or get around how Maple works, or reach other people's accounts.
      We may suspend accounts that do.
    </p>

    <h2>Answer checking</h2>
    <p>
      When you type an answer, Maple may use an AI model to decide whether it matches. It can be
      wrong, so treat its verdict as a helpful check, not a grade.
    </p>

    <h2>No guarantees</h2>
    <p>
      Maple is provided as is. We work to keep it running and your cards safe, but we can't promise
      it will always be available or free of mistakes, so export anything you can't afford to lose.
      As far as the law allows, we aren't liable for indirect losses from using Maple.
    </p>

    <h2>Credits</h2>
    <p>
      On Windows, flag emoji are drawn with flag art from
      <a href="https://github.com/jdecked/twemoji">Twemoji</a>, © Twitter, Inc. and other
      contributors, used under <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>.
    </p>

    <h2>Contact</h2>
    <p>
      Questions about these terms: email
      <a href="mailto:privacy@getmaple.cards">privacy@getmaple.cards</a>.
    </p>

    <h2>Changes</h2>
    <p>
      We may change Maple or these terms. If the terms change, we'll update the date at the top;
      using Maple after that means you accept them. See also our
      <RouterLink to="/privacy">Privacy</RouterLink> page.
    </p>
  </LegalPage>
</template>
