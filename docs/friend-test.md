# Testing CrewSync with a friend

Two people, two laptops, two networks if you can. About 30 minutes. This is the one test that can't be done on one laptop.

You both need CrewSync, Claude Code signed in to your own account, and Node.js. Use a small project you don't mind breaking.

## Connecting

1. One of you creates a room and presses **Invite**. The other joins with the code.
   Both windows should say **Connected**, and show the other person as online.
2. Turn the Wi-Fi off on one laptop for a minute, then on again. It should connect again by itself.

## Working

3. Both press **Start Claude Code**. Ask each AI for something in a different file. Each of you should see the other's AI at work.
4. Ask both AIs to change the same file. The second should say that it is claimed.
5. Make a task with two steps on the **Board**, tick one off, and drag the task to **Doing**. The other sees it move.
6. Turn on **File sharing** on both laptops and change a file. It should arrive at the other laptop.

## Talking

7. Send a message, a picture and a file of a few MB in **Chat**. The other presses **Get it** and opens the file.
8. Write to `@name's AI`. Their laptop asks them first, then the answer comes back.
9. Call each other from the top bar. Can you hear each other? Different networks matter most here. CrewSync has no server to
   pass calls through, so on some networks a call can't connect.

## Stopping

10. Leave the room, or pause sharing in **Room settings**. The other should see it straight away, and nothing more should arrive.
11. The host opens **Room settings**, saves the room as a file, then closes the room. The other is told, and can't come back in.

## Writing down what went wrong

Note the number, what you saw and what you expected. **App settings**, **Report a problem**, has the version and the last errors
in it. Read it before you send it to anyone.
