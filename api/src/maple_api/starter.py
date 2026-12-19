"""Starter workspaces: three ready-made workspaces every account gets once, so there's
something to study straight away.

They're added the first time the account's workspaces are listed after sign-in (accounts
made before this existed get them too). The account remembers it, in `starterSeededAt`, so
they never come back after that, even if renamed or emptied. A workspace is skipped when the
account already has one with the same name.
"""

from __future__ import annotations

import logging

from botocore.exceptions import ClientError

from maple_api import accounts, decks, notes, workspaces

logger = logging.getLogger(__name__)

# (workspace, [(deck, description, [(front, back), ...]), ...])
STARTER: list[tuple[str, list[tuple[str, str, list[tuple[str, str]]]]]] = [
    (
        "English to Spanish",
        [
            (
                "Simple",
                "Everyday words and phrases.",
                [
                    ("Hello", "Hola"),
                    ("Thank you", "Gracias"),
                    ("Please", "Por favor"),
                    ("Good morning", "Buenos días"),
                    ("Goodbye", "Adiós"),
                    ("How are you?", "¿Cómo estás?"),
                    ("Water", "El agua"),
                    ("The house", "La casa"),
                    ("The dog", "El perro"),
                    ("To eat", "Comer"),
                ],
            ),
            (
                "Advanced",
                "Idioms, the subjunctive and compound tenses.",
                [
                    ("I hope you feel better.", "Espero que te sientas mejor."),
                    ("As soon as I arrive, I'll call you.", "En cuanto llegue, te llamo."),
                    ("I would have gone if I had known.", "Habría ido si lo hubiera sabido."),
                    (
                        "They had already left when we arrived.",
                        "Ya se habían ido cuando llegamos.",
                    ),
                    ("Even if it rains, we'll go out.", "Aunque llueva, saldremos."),
                    ("I miss you.", "Te extraño. (In Spain: Te echo de menos.)"),
                    ("It's no big deal.", "No es para tanto."),
                    ("To realize", "Darse cuenta de"),
                    ("To get used to", "Acostumbrarse a"),
                    ("To make a decision", "Tomar una decisión"),
                ],
            ),
        ],
    ),
    (
        "English to Japanese",
        [
            (
                "Simple",
                "Everyday words and phrases, with readings over the kanji.",
                [
                    ("Hello", "こんにちは"),
                    ("Thank you", "ありがとう"),
                    ("Please", "お 願[ねが]いします"),
                    ("Good morning", "おはようございます"),
                    ("Goodbye", "さようなら"),
                    ("Excuse me", "すみません"),
                    ("Water", "水[みず]"),
                    ("Cat", "猫[ねこ]"),
                    ("Japan", "日本[にほん]"),
                    ("To eat", "食[た]べる"),
                ],
            ),
            (
                "Advanced",
                "Set phrases, polite forms and experience with ～たことがある.",
                [
                    ("Nice to meet you.", "はじめまして。"),
                    ("I'm looking forward to it.", "楽[たの]しみにしています。"),
                    ("I have been to Japan before.", "日本[にほん]に 行[い]ったことがあります。"),
                    ("It can't be helped.", "仕方[しかた]がない。"),
                    ("Take care of yourself. (to someone unwell)", "お 大事[だいじ]に。"),
                    ("I want to eat sushi.", "寿司[すし]が 食[た]べたいです。"),
                    (
                        "I don't understand Japanese well.",
                        "日本語[にほんご]がよく 分[わ]かりません。",
                    ),
                    ("Thank you for your hard work.", "お 疲[つか]れ 様[さま]でした。"),
                    (
                        "Could you say that once more, please?",
                        "もう 一度[いちど] 言[い]ってください。",
                    ),
                    ("To get used to", "慣[な]れる"),
                ],
            ),
        ],
    ),
    (
        "Organic Chemistry",
        [
            (
                "Lecture 1",
                "Structure and bonding.",
                [
                    (
                        "Hybridization of a carbon with four single bonds",
                        "sp³ (tetrahedral, 109.5°)",
                    ),
                    ("Bond angle around an sp² carbon", "120° (trigonal planar)"),
                    ("Hybridization of each carbon in a C≡C triple bond", "sp (linear, 180°)"),
                    ("A pi (π) bond forms from…", "Side-by-side overlap of p orbitals"),
                    (
                        "Formula for formal charge",
                        "Valence electrons − nonbonding electrons − ½ bonding electrons",
                    ),
                    ("Functional group R–OH", "Alcohol"),
                    ("Functional group R–C(=O)–R′, a C=O between two carbons", "Ketone"),
                    ("Which is more electronegative, carbon or oxygen?", "Oxygen"),
                ],
            ),
            (
                "Lecture 2",
                "Alkanes, conformations and stereochemistry.",
                [
                    ("General formula of an acyclic alkane", "CₙH₂ₙ₊₂"),
                    ("IUPAC name of CH₃CH₂CH₂CH₃", "Butane"),
                    ("Name prefix for a five-carbon parent chain", "Pent-"),
                    (
                        "Most stable conformation of butane, about the C2–C3 bond",
                        "Anti (the methyl groups 180° apart)",
                    ),
                    ("Most stable conformation of cyclohexane", "Chair"),
                    ("Position large substituents prefer on a cyclohexane chair", "Equatorial"),
                    (
                        "A carbon bonded to four different groups",
                        "A chirality center (stereocenter)",
                    ),
                    ("Stereoisomers that are non-superimposable mirror images", "Enantiomers"),
                    ("Stereoisomers that are not mirror images", "Diastereomers"),
                    (
                        "In Cahn–Ingold–Prelog rules, priority goes first by…",
                        "Higher atomic number",
                    ),
                ],
            ),
        ],
    ),
]


def _claim(user_id: str) -> bool:
    """Mark the account as seeded; True only for the one request that does it. Only for an
    account that exists (made at sign-in)."""
    try:
        accounts.table().update_item(
            Key={"userId": user_id},
            UpdateExpression="SET starterSeededAt = :now",
            ConditionExpression="attribute_exists(userId) AND attribute_not_exists(starterSeededAt)",
            ExpressionAttributeValues={":now": accounts.now_iso()},
        )
        return True
    except ClientError as err:
        if err.response["Error"]["Code"] == "ConditionalCheckFailedException":
            return False
        raise


def seed(user_id: str) -> int:
    """Add the starter workspaces if this account hasn't had them. Returns how many were added.
    Never fails the request it runs in: a problem is logged and the rest is skipped."""
    try:
        if not _claim(user_id):
            return 0
        taken = {w["name"].casefold() for w in workspaces.list_workspaces(user_id)}
        added = 0
        for ws_name, ws_decks in STARTER:
            if ws_name.casefold() in taken:
                continue
            ws = workspaces.create_workspace(user_id, ws_name)
            for deck_name, description, cards in ws_decks:
                deck = decks.create_deck(
                    user_id, ws["id"], {"name": deck_name, "description": description}
                )
                notes.add_notes(
                    user_id,
                    ws["id"],
                    deck["id"],
                    "basic",
                    [{"front": f, "back": b} for f, b in cards],
                )
            added += 1
        return added
    except Exception:  # listing workspaces must still work
        logger.exception("Couldn't add the starter workspaces")
        return 0
