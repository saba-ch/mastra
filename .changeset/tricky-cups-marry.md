---
'@mastra/playground-ui': minor
---

`LinkComponentProvider` no longer needs `paths`. An app outside Studio passes its router's `Link` and `navigate` only, and the Bots components open threads through it without a page reload.

```tsx
<LinkComponentProvider Link={Link} navigate={navigate}>
  <MessageList {...channel} taskHref={id => `/tasks/${id}`} />
</LinkComponentProvider>
```

`LinkComponentProviderProps['paths']` is now optional; type a paths object as `LinkComponentPaths`.
