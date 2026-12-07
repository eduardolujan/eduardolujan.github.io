---
title: "How Valhalla could change Java data structures"
description: "What JEP 401 actually previews in JDK 28, and what it changes for flattening, nulls, map keys and the dream of a contiguous ArrayList<Point>."
pubDate: 2026-12-11T09:00:00Z
lang: en
tags: ["Java", "JVM", "Software Architecture"]
draft: false
---

## The preview that finally landed

I have been waiting for Valhalla for so long that I stopped counting the prototypes. What changed this year is that JEP 401, Value Objects (Preview), is integrated into JDK 28. JDK 28 is in Rampdown Phase One and scheduled for general availability on 9 March 2027. That does not mean you should ship it. A preview feature is experimental by definition: it needs `--enable-preview` at compile time and at run time, and preview class files are tied to the release that produced them. But it does mean we can finally discuss the data-structure consequences with something concrete ahead of us.

## Identity is the hidden field

Every Java object today carries something no declaration mentions: identity. It is what makes `==` a pointer comparison, what gives `synchronized` a monitor to lock, and what `System.identityHashCode` returns. Our data structures are built on it. Hash maps use `==` as a fast path before `equals`, `IdentityHashMap` exists to expose the distinction, and `WeakHashMap` gives a key's identity a lifetime.

A value object is immutable and interchangeable. Two instances with the same field values are indistinguishable, and `==` says so. You declare one with the `value` modifier, which makes the class final and its fields final. Records are the natural fit:

```java
// JDK 28 preview: javac --release 28 --enable-preview Demo.java
// run: java --enable-preview Demo

value record Point(int x, int y) { }
```

Under the preview, thirty platform classes become value classes: the boxed primitives, the `Optional` family and several `java.time` types. `String` does not, because its API and implementation still depend on identity. That list is a good map of the design space: small, immutable carriers.

## What JDK 28 actually gives you

The interesting part is not the syntax. It is that a reference no longer has to be a pointer. The JVM can encode a value object directly in a field or an array element, which the JEP calls reference flattening, or keep its fields in registers and locals, which it calls reference scalarization. Neither is something you request. They are optimisations the JVM applies when it can prove that the static type is a concrete value class.

| Piece | Status in JDK 28 |
| --- | --- |
| Value objects (JEP 401) | Preview |
| Flattening of fields and arrays | Best effort, size-limited |
| Scalarization | Best effort, C2 only |
| Null-restricted types (`Point!`) | Draft JEP, not targeted |
| Specialised generics | Future work |

That static-type condition is the one I care about most. A field of type `Object`, an interface or a generic `T` is polymorphic, so the JVM has to use an ordinary reference encoding. `Integer[]` can be flattened; `Object[]` cannot. Flattening also has to respect atomicity. A mutable field or array element must be read and written atomically, so the payload plus a null flag has to fit an atomic word, usually 64 bits. A `Point` with two `int` fields is already 64 bits of payload; add the null flag and it no longer fits. A nullable `Point[]` may therefore stay an array of pointers. The JVM decides, and the details are implementation-specific.

```mermaid
flowchart TD
    A["Reference to a value object"] --> B{"Static type is a concrete value class?"}
    B -- "No: Object, T, interface" --> C["Heap object plus pointer<br/>no flattening"]
    B -- "Yes" --> D{"Where is it stored?"}
    D -- "Local variable or parameter" --> E["Scalarised after C2<br/>no allocation when optimised"]
    D -- "Field or array element" --> F{"Payload plus null flag fits<br/>an atomic word?"}
    F -- "Yes" --> G["Flattened: fields inline<br/>no header, no pointer"]
    F -- "No" --> H{"Strictly initialised final field<br/>of a value class?"}
    H -- "Yes" --> I["Non-atomic flattening possible"]
    H -- "No" --> C
```

The value-class field case is worth noting. Its fields never change after construction, so there is no concurrent write to race with, and JDK 28 can flatten a larger payload there than in a mutable field. Scalarization is different again: it has no size limit, but it only happens once C2 compiles the method. During warm-up you still allocate, and reads from flattened fields may allocate temporarily. That is not a reason to dismiss the feature; it is a reason to measure real workloads instead of trusting a microbenchmark that starts after warm-up.

## The ArrayList<Point> question

This is where I want to be precise, because "Valhalla makes `ArrayList<Point>` contiguous" is the sentence I see repeated most often, and it is not what JDK 28 does. `ArrayList` stores an `Object[]`. The element type seen by the JVM is `Object`, so each element is a reference. The `Point` objects have no identity, but the list is still an array of pointers to them.

What you can get is `Point[]`, whose component type is concrete. For `ArrayList<Point>` to hold the points inline, the JVM has to instantiate the generic class for `Point` so that the backing array is effectively `Point[]`. That is specialised generics, which Valhalla lists as a separate feature set: the parametric JVM. It is not in JDK 28. Value objects are a prerequisite for that future, not the whole of it.

Null is the second missing piece. A value object is still a reference type and can be null, which surprises people who assume that "value" means "primitive". Every nullable flattened encoding spends bits on a null flag, and those bits count against the atomic word. Null-restricted types, written `Point!`, would exclude null and let the JVM drop the flag. They are draft JEPs, 8316779 and 8303099, and they are not targeted at JDK 28. The draft also proposes implicit constructors and zero instances so that arrays of `Point!` have a default value. None of that is in the preview.

## Optional, maps and identity-sensitive code

`Optional` is in the migrated list, which is neat: the wrapper becomes a value object. But `Optional<Point>` still stores its payload in a field of erased type `Object`. The wrapper improves; the payload inside it does not. `OptionalInt` is the more interesting case because it holds an `int` directly. The lesson is that value classes let you write small wrappers that the JVM can dissolve. They do not repeal erasure.

Value objects are reasonable map keys as long as `equals` and `hashCode` agree. For a value class, the inherited `Object.hashCode` is computed from field values, and `System.identityHashCode` is specified to hash the class together with those values. That is coherent with equality by state, and it changes what identity-based code means. `HashMap` starts a key comparison with `==`; for a value object that is now a deep field comparison, not a pointer check. The JEP itself warns that `==` can take unbounded time on large trees of value objects. `IdentityHashMap` has no sensible meaning for value objects, and `WeakHashMap` is explicitly called out as a problem area because weak semantics are built on identity.

Synchronisation is the clearest break. `synchronized (point)` is a compile error when the static type is a value class, and it throws `IdentityException` if you widen the reference to `Object`. The preview adds `Objects.hasIdentity` and `IdentityException` so you can query and fail explicitly instead of guessing. `System.identityHashCode` still returns something stable for a given state, but it is no longer per-instance, and it can expose private field values. And `==` is not `equals`: two equivalent substrings can be `equals` without being `==`, and different `NaN` bit patterns make the gap visible. Arrays remain identity objects even when their elements are value objects.

## Migration and trade-offs

Adding or removing `value` is binary compatible for a final class with final fields, but behavioural compatibility is a different question. Audit anything that relies on constructor uniqueness, synchronisation, identity hashing, identity maps, serialisation or deep reflection. Override `equals` and `hashCode` before migrating. Deprecate public constructors in favour of factories. Test old class files too: the JEP notes that code compiled against a migrated value class without preview may not be fully optimised.

Concretely, I would reach for value classes for coordinates, money amounts, ranges, IDs wrapped around a single primitive, and small result types. I would not reach for them for entities with a lifecycle, objects that guard mutable state, or anything I synchronise on. The test is not "is it immutable?" but "would I care if two equal instances were the same instance?". If the answer is no, identity is accidental baggage.

My assessment: the mental model is more valuable than any benchmark right now. Flattening is best-effort and size-limited. Scalarization waits for C2. Generic code gets nothing yet. Null-restricted types are not here. Preview means the syntax can still change. But identity was never free; we just never had to account for it. If I were designing a new immutable type today, I would make it final, give it final fields, and write `equals` and `hashCode` as if `value` were coming. That costs nothing, and it prepares the class for the day when adding one word is the whole change.

## References

- [JEP 401: Value Objects (Preview)](https://openjdk.org/jeps/401)
- [Project Valhalla](https://openjdk.org/projects/valhalla/)
- [Value Objects](https://openjdk.org/projects/valhalla/value-objects)
- [JEP draft 8316779: Null-Restricted Value Class Types (Preview)](https://openjdk.org/jeps/8316779)
- [JEP draft 8303099: Null-Restricted and Nullable Types (Preview)](https://openjdk.org/jeps/8303099)
- [JEP 539: Strict Field Initialization in the JVM (Preview)](https://openjdk.org/jeps/539)
- [JDK 28](https://openjdk.org/projects/jdk/28/)
- [JDK 28 early-access builds](https://jdk.java.net/28/)
