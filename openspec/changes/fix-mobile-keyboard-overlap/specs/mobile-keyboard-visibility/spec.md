## ADDED Requirements

### Requirement: Focused modal input stays visible above the mobile keyboard
The system SHALL ensure that, on mobile, a text input or textarea focused
inside one of this plugin's modals remains visible above the on-screen
keyboard, rather than being hidden behind it.

#### Scenario: Typing a pairing code on mobile
- **WHEN** a user on a mobile device opens the "Join with a code" field in
  the pairing modal and the on-screen keyboard appears
- **THEN** the pairing-code input remains visible, not covered by the
  keyboard, while it has focus

#### Scenario: Editing a device nickname on mobile
- **WHEN** a user on a mobile device focuses a device-nickname text field
  in the paired-devices modal or the post-pairing success screen and the
  on-screen keyboard appears
- **THEN** the nickname input remains visible, not covered by the keyboard,
  while it has focus

#### Scenario: No lingering effect after the keyboard closes
- **WHEN** a user dismisses the on-screen keyboard or moves focus away from
  every input inside one of this plugin's modals
- **THEN** the modal returns to its normal layout, with no extra blank
  space left behind

#### Scenario: No effect on desktop
- **WHEN** the plugin's modals are opened on a desktop (non-mobile) session
- **THEN** no keyboard-avoidance spacing is applied, regardless of input
  focus

### Requirement: New modals adopt keyboard visibility by construction
The system SHALL provide a single shared mechanism that any modal defined
by this plugin can opt into, so that a modal with a text input keeps that
input visible above the mobile keyboard without re-implementing the fix
per modal.

#### Scenario: A new modal with a text input
- **WHEN** a developer adds a new modal to the plugin with a text input and
  applies the plugin's shared mobile-keyboard-visibility mechanism to it
- **THEN** that modal's focused input also stays visible above the mobile
  keyboard, consistent with the plugin's existing modals, without
  modal-specific keyboard-handling code
