# Work UI changes

As primary agent, load `ui-screenshot-review` when changing or verifying a UI.
Use its single independent review and stop at its round limit. Prefer direct
implementation when delegation would duplicate the effort.
The configured agent set governs availability: if `ui-reviewer` is unavailable,
report independent review as NOT VERIFIED without substituting another role.
