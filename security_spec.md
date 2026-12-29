# Security Specification — JU LU HOGAR

**Project ID:** `gen-lang-client-0120734882`  
**Firestore Database ID:** `ai-studio-julu-379034cc-6558-408f-82a1-b2550242053c`  
**Sole Administrator:** `lisandrogabrielklu2@gmail.com`

## 1. Roles & Authorization Model
- **`isAdmin()`**: Requires `request.auth != null`, `request.auth.token.email_verified == true`, `request.auth.token.email == 'lisandrogabrielklu2@gmail.com'`, and `(!('role' in request.auth.token) || request.auth.token.role == 'admin')`.
  - If an unverified account spoofs the admin email → denied.
  - If any other account (including the former template admin `brdropshippingmisiones@gmail.com`) carries a custom claim `role: 'admin'` → denied.
  - If `lisandrogabrielklu2@gmail.com` receives an explicit revocation claim `role: 'customer'` → denied.
- **`isOwner(userId)`**: Requires `isVerified()` and `request.auth.uid == userId`.
- **Default Deny**: Catch-all `match /{document=**} { allow read, write: if false; }`.

## 2. Collection Data Invariants
| Collection | Read (`get` / `list`) | Create | Update | Delete | Key Invariants |
|---|---|---|---|---|---|
| `users/{uid}` | Owner or admin (`list`: admin only) | Verified owner with `role == 'customer'` (or sole admin with `role == 'admin'`) | Owner (profile fields only, immutable `role`, `uid`, `email`, `active`, `createdAt`) or admin (can toggle `active`, update profile; cannot escalate another user to `admin`) | Admin only (not self) | `email` matches auth token on create, `role` locked against self-escalation |
| `products/{productId}` | Public if `active == true`; admin all | Admin only + `createdAt == request.time` + existing category | Admin only + immutable `createdAt` + allowlisted keys | Admin only | Positive ARS price, bounded arrays/strings |
| `categories/{categoryId}` | Public if `active == true`; admin all | Admin only | Admin only + allowlisted keys | Admin only | Slug pattern, non-negative order |
| `orders/{orderId}` | Owner (`userId == auth.uid`) or admin | Verified user with `userId == auth.uid`, `status == 'pending'`, `createdAt == request.time`, `updatedAt == request.time` | Owner: only `pending -> cancelled` (`status`, `updatedAt`); Admin: valid transition graph, terminal states (`delivered`, `cancelled`) locked | Denied (`false`) | `total == subtotal - discountAmount + shippingCost` (bounded), `items.size() >= 1 && <= 50`, immutable pricing/ownership |
| `carts/{uid}` | Owner only (`list`: denied) | Owner only (`updatedAt == request.time`) | Owner only (`updatedAt == request.time`) | Owner only | Max 50 items, strict key allowlist |
| `inventory/{productId}` | Admin only | Admin only (`updatedAt == request.time`) | Admin only (`updatedAt == request.time`) | Admin only | `stock >= 0`, `reserved >= 0`, `reserved <= stock`, `lowStockThreshold >= 0` |
| `settings/{settingId}` | Public `get` on `store` only (`list`: admin) | Admin only on `store` | Admin only on `store` + allowlisted keys | Denied (`false`) | Hex colors, optional HTTPS URLs, bounded sizes |
| `promos/{promoId}` | Public if `active == true`; admin all | Admin only | Admin only + allowlisted keys | Admin only | `endsAt >= startsAt`, discount 1..90 |
| `coupons/{code}` | `get`: public if `active == true` or admin; `list`: public if `active && visible` or admin | Admin only | Admin only + immutable `code` | Admin only | `code == docId`, uppercase alphanumeric 3..20 |

## 3. Dirty Dozen Malicious Payloads
1. **Customer role self-escalation on create** (`users/{uid}` with `role: 'admin'`) → Denied.
2. **Customer role self-escalation on update** (`users/{uid}` updating `role` or `active`) → Denied.
3. **Former template admin hijack** (`brdropshippingmisiones@gmail.com` attempting admin write on `products`/`settings`) → Denied.
4. **Cross-tenant order read** (`custA` calling `get` or `list` on `custB`'s order) → Denied.
5. **Cross-tenant cart read/write** (`custA` reading/writing `carts/custB`) → Denied.
6. **Customer reading inventory** (`custA` reading `inventory/{id}`) → Denied.
7. **Forged order status on create** (customer creating order with `status: 'confirmed'` or `status: 'delivered'`) → Denied.
8. **Tampered order total on create** (`total: 1` when `subtotal: 50000`) → Denied.
9. **Customer altering order price/items after create** → Denied.
10. **Customer cancelling already-shipped order** (`shipped -> cancelled`) → Denied.
11. **Admin mutating terminal order** (`delivered -> pending` or `cancelled -> confirmed`) → Denied.
12. **Client spoofing timestamps / injecting unknown keys** (`createdAt` != `request.time`, extra `isAdmin: true` field on `orders`/`users`) → Denied.
