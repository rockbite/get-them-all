package com.rockbite.mobile.playbilling;

import android.app.Activity;
import com.android.billingclient.api.AcknowledgePurchaseParams;
import com.android.billingclient.api.BillingClient;
import com.android.billingclient.api.BillingClientStateListener;
import com.android.billingclient.api.BillingFlowParams;
import com.android.billingclient.api.BillingResult;
import com.android.billingclient.api.ConsumeParams;
import com.android.billingclient.api.PendingPurchasesParams;
import com.android.billingclient.api.ProductDetails;
import com.android.billingclient.api.Purchase;
import com.android.billingclient.api.PurchasesUpdatedListener;
import com.android.billingclient.api.QueryProductDetailsParams;
import com.android.billingclient.api.QueryPurchasesParams;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import org.json.JSONException;

/**
 * Google Play Billing for one-time products. This plugin never consumes or acknowledges on its
 * own: the web client calls consumePurchase/acknowledgePurchase only after the Rockbite purchase
 * validator accepted the token and the coins were saved.
 */
@CapacitorPlugin(name = "RockbitePlayBilling")
public class RockbitePlayBillingPlugin extends Plugin implements PurchasesUpdatedListener {
    private final List<ReadyRequest> readyRequests = new ArrayList<>();
    private final Map<String, ProductDetails> productCache = new ConcurrentHashMap<>();
    private BillingClient billingClient = null;
    private boolean connecting = false;
    private PluginCall pendingPurchaseCall = null;
    private String pendingPurchaseProductId = null;
    private boolean pendingPurchaseLaunched = false;

    @PluginMethod
    public void getProducts(PluginCall call) {
        List<String> productIds = readProductIds(call);
        if (productIds == null) return;
        withReadyClient(call, client -> queryProductDetails(client, productIds, (result, products) -> {
            if (!isOk(result)) {
                rejectBillingCall(call, result, "Failed to fetch Google Play products.");
                return;
            }
            JSArray array = new JSArray();
            for (ProductDetails product : products) {
                productCache.put(product.getProductId(), product);
                array.put(productJson(product));
            }
            JSObject response = new JSObject();
            response.put("products", array);
            call.resolve(response);
        }));
    }

    @PluginMethod
    public void purchaseProduct(PluginCall call) {
        String productId = call.getString("productId", "").trim();
        if (productId.isEmpty()) {
            call.reject("productId is required.", "PRODUCT_ID_REQUIRED");
            return;
        }
        String obfuscatedAccountId = call.getString("obfuscatedAccountId", "").trim();
        if (!isCanonicalUuid(obfuscatedAccountId)) {
            call.reject("obfuscatedAccountId must be the canonical purchase account UUID.", "ACCOUNT_BINDING_REQUIRED");
            return;
        }
        if (pendingPurchaseCall != null) {
            call.reject("A Google Play purchase is already in progress.", "PURCHASE_IN_PROGRESS");
            return;
        }
        // Reserve the single purchase slot before the asynchronous product query.
        pendingPurchaseCall = call;
        pendingPurchaseProductId = productId;
        pendingPurchaseLaunched = false;

        withReadyClient(call, client -> {
            ProductDetails cached = productCache.get(productId);
            if (cached != null) {
                launchPurchaseFlow(call, client, cached, obfuscatedAccountId);
                return;
            }
            queryProductDetails(client, Collections.singletonList(productId), (result, products) -> {
                if (!isOk(result)) {
                    clearPendingPurchase(call);
                    rejectBillingCall(call, result, "Failed to fetch the Google Play product before purchase.");
                    return;
                }
                ProductDetails product = null;
                for (ProductDetails candidate : products) {
                    if (candidate.getProductId().equals(productId)) product = candidate;
                }
                if (product == null) {
                    clearPendingPurchase(call);
                    call.reject("Google Play product was not found: " + productId, "PRODUCT_NOT_FOUND");
                    return;
                }
                productCache.put(product.getProductId(), product);
                launchPurchaseFlow(call, client, product, obfuscatedAccountId);
            });
        });
    }

    /** Owned one-time purchases: unconsumed consumables and acknowledged or pending entitlements. */
    @PluginMethod
    public void queryPurchases(PluginCall call) {
        withReadyClient(call, client -> client.queryPurchasesAsync(
            QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build(),
            (result, purchases) -> {
                if (!isOk(result)) {
                    rejectBillingCall(call, result, "Failed to query Google Play purchases.");
                    return;
                }
                JSObject response = new JSObject();
                response.put("purchases", purchasesJson(purchases));
                call.resolve(response);
            }
        ));
    }

    @PluginMethod
    public void consumePurchase(PluginCall call) {
        String token = call.getString("purchaseToken", "").trim();
        if (token.isEmpty()) {
            call.reject("purchaseToken is required.", "PURCHASE_TOKEN_REQUIRED");
            return;
        }
        withReadyClient(call, client -> client.consumeAsync(
            ConsumeParams.newBuilder().setPurchaseToken(token).build(),
            (result, consumedToken) -> {
                if (!isFinishSuccess(result)) {
                    rejectBillingCall(call, result, "Failed to consume the Google Play purchase.");
                    return;
                }
                call.resolve(finishJson(result));
            }
        ));
    }

    @PluginMethod
    public void acknowledgePurchase(PluginCall call) {
        String token = call.getString("purchaseToken", "").trim();
        if (token.isEmpty()) {
            call.reject("purchaseToken is required.", "PURCHASE_TOKEN_REQUIRED");
            return;
        }
        withReadyClient(call, client -> client.acknowledgePurchase(
            AcknowledgePurchaseParams.newBuilder().setPurchaseToken(token).build(),
            result -> {
                if (!isFinishSuccess(result)) {
                    rejectBillingCall(call, result, "Failed to acknowledge the Google Play purchase.");
                    return;
                }
                call.resolve(finishJson(result));
            }
        ));
    }

    @Override
    public void onPurchasesUpdated(BillingResult result, List<Purchase> purchases) {
        // Every update, including PENDING -> PURCHASED transitions that arrive later, is announced
        // so the web client can recover it. Tokens are not logged natively.
        JSObject event = new JSObject();
        event.put("responseCode", result.getResponseCode());
        event.put("code", responseCodeName(result.getResponseCode()));
        event.put("purchases", purchasesJson(purchases));
        notifyListeners("purchasesUpdated", event);

        PluginCall call = pendingPurchaseCall;
        if (call == null || !pendingPurchaseLaunched) return;
        String productId = pendingPurchaseProductId;
        clearPendingPurchase(call);
        if (!isOk(result)) {
            rejectBillingCall(call, result, result.getResponseCode() == BillingClient.BillingResponseCode.USER_CANCELED
                ? "Google Play purchase was cancelled." : "Google Play purchase failed.");
            return;
        }
        Purchase purchase = findPurchase(purchases, productId);
        if (purchase == null) {
            call.reject("Google Play did not return a purchase for " + productId + ".", "PURCHASE_NOT_FOUND");
            return;
        }
        JSObject response = new JSObject();
        response.put("purchase", purchaseJson(purchase));
        call.resolve(response);
    }

    @Override
    protected void handleOnDestroy() {
        if (billingClient != null) {
            billingClient.endConnection();
            billingClient = null;
        }
        readyRequests.clear();
        productCache.clear();
        pendingPurchaseCall = null;
        pendingPurchaseProductId = null;
        pendingPurchaseLaunched = false;
        connecting = false;
    }

    private void launchPurchaseFlow(PluginCall call, BillingClient client, ProductDetails product, String accountId) {
        Activity activity = getActivity();
        activity.runOnUiThread(() -> {
            // The offer shown as the price must be the offer that is bought.
            ProductDetails.OneTimePurchaseOfferDetails offer = displayOffer(product);
            BillingFlowParams.ProductDetailsParams.Builder productParams =
                BillingFlowParams.ProductDetailsParams.newBuilder().setProductDetails(product);
            if (offer != null && offer.getOfferToken() != null && !offer.getOfferToken().trim().isEmpty()) {
                productParams.setOfferToken(offer.getOfferToken());
            }
            BillingFlowParams.Builder flow = BillingFlowParams.newBuilder()
                .setProductDetailsParamsList(Collections.singletonList(productParams.build()))
                .setObfuscatedAccountId(accountId);
            String contextId = call.getString("obfuscatedProfileId");
            if (contextId != null) flow.setObfuscatedProfileId(contextId);
            BillingFlowParams params = flow.build();
            if (pendingPurchaseCall != call) {
                call.reject("The Google Play purchase request is no longer active.", "PURCHASE_INTERRUPTED");
                return;
            }
            pendingPurchaseLaunched = true;
            BillingResult result = client.launchBillingFlow(activity, params);
            if (isOk(result)) return;
            if (result.getResponseCode() == BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED) {
                // An earlier purchase of this consumable was never consumed: hand it back for recovery.
                pendingPurchaseLaunched = false;
                resolveOwnedPurchase(call, client, product.getProductId());
                return;
            }
            clearPendingPurchase(call);
            rejectBillingCall(call, result, "Failed to open the Google Play purchase.");
        });
    }

    private void resolveOwnedPurchase(PluginCall call, BillingClient client, String productId) {
        client.queryPurchasesAsync(
            QueryPurchasesParams.newBuilder().setProductType(BillingClient.ProductType.INAPP).build(),
            (result, purchases) -> {
                clearPendingPurchase(call);
                if (!isOk(result)) {
                    rejectBillingCall(call, result, "The product is already owned, but owned purchases could not be queried.");
                    return;
                }
                Purchase purchase = findPurchase(purchases, productId);
                if (purchase == null) {
                    call.reject("The product is already owned, but no matching purchase was returned.", "ITEM_ALREADY_OWNED");
                    return;
                }
                JSObject response = new JSObject();
                response.put("purchase", purchaseJson(purchase));
                call.resolve(response);
            }
        );
    }

    private void withReadyClient(PluginCall call, ReadyCallback callback) {
        Activity activity = getActivity();
        activity.runOnUiThread(() -> {
            BillingClient client = billingClient(activity);
            if (client.isReady()) {
                callback.onReady(client);
                return;
            }
            readyRequests.add(new ReadyRequest(call, callback));
            if (connecting) return;
            connecting = true;
            client.startConnection(new BillingClientStateListener() {
                @Override
                public void onBillingSetupFinished(BillingResult result) {
                    activity.runOnUiThread(() -> {
                        connecting = false;
                        List<ReadyRequest> requests = new ArrayList<>(readyRequests);
                        readyRequests.clear();
                        for (ReadyRequest request : requests) {
                            if (isOk(result)) request.callback.onReady(client);
                            else {
                                clearPendingPurchase(request.call);
                                rejectBillingCall(request.call, result, "Google Play Billing is not available.");
                            }
                        }
                    });
                }

                @Override
                public void onBillingServiceDisconnected() {
                    activity.runOnUiThread(() -> {
                        connecting = false;
                        List<ReadyRequest> requests = new ArrayList<>(readyRequests);
                        readyRequests.clear();
                        for (ReadyRequest request : requests) {
                            clearPendingPurchase(request.call);
                            request.call.reject("Google Play Billing service disconnected.", "SERVICE_DISCONNECTED");
                        }
                    });
                }
            });
        });
    }

    private BillingClient billingClient(Activity activity) {
        if (billingClient == null) {
            billingClient = BillingClient.newBuilder(activity)
                .setListener(this)
                .enablePendingPurchases(PendingPurchasesParams.newBuilder().enableOneTimeProducts().build())
                .build();
        }
        return billingClient;
    }

    private void queryProductDetails(BillingClient client, List<String> productIds, ProductDetailsCallback callback) {
        List<QueryProductDetailsParams.Product> products = new ArrayList<>();
        for (String productId : productIds) {
            products.add(QueryProductDetailsParams.Product.newBuilder()
                .setProductId(productId)
                .setProductType(BillingClient.ProductType.INAPP)
                .build());
        }
        client.queryProductDetailsAsync(
            QueryProductDetailsParams.newBuilder().setProductList(products).build(),
            (result, details) -> callback.onResult(
                result,
                details == null ? Collections.emptyList() : details.getProductDetailsList()
            )
        );
    }

    private JSObject productJson(ProductDetails product) {
        JSObject json = new JSObject();
        json.put("productId", product.getProductId());
        json.put("title", product.getTitle());
        json.put("supportsPurchaseContext", true);
        json.put("description", product.getDescription());
        ProductDetails.OneTimePurchaseOfferDetails offer = displayOffer(product);
        if (offer != null) {
            json.put("priceFormatted", offer.getFormattedPrice());
            json.put("priceAmountMicros", offer.getPriceAmountMicros());
            json.put("currencyCode", offer.getPriceCurrencyCode());
        }
        return json;
    }

    private JSObject purchaseJson(Purchase purchase) {
        JSObject json = new JSObject();
        JSArray productIds = new JSArray();
        for (String productId : purchase.getProducts()) productIds.put(productId);
        json.put("productIds", productIds);
        json.put("productId", purchase.getProducts().isEmpty() ? "" : purchase.getProducts().get(0));
        json.put("purchaseToken", purchase.getPurchaseToken());
        json.put("purchaseState", purchaseStateName(purchase.getPurchaseState()));
        json.put("acknowledged", purchase.isAcknowledged());
        json.put("quantity", purchase.getQuantity());
        json.put("orderId", purchase.getOrderId());
        if (purchase.getAccountIdentifiers() != null) {
            json.put("obfuscatedAccountId", purchase.getAccountIdentifiers().getObfuscatedAccountId());
            json.put("obfuscatedProfileId", purchase.getAccountIdentifiers().getObfuscatedProfileId());
        }
        return json;
    }

    private JSArray purchasesJson(List<Purchase> purchases) {
        JSArray array = new JSArray();
        if (purchases != null) for (Purchase purchase : purchases) array.put(purchaseJson(purchase));
        return array;
    }

    private JSObject finishJson(BillingResult result) {
        JSObject json = new JSObject();
        json.put("alreadyFinished", result.getResponseCode() == BillingClient.BillingResponseCode.ITEM_NOT_OWNED);
        return json;
    }

    private ProductDetails.OneTimePurchaseOfferDetails displayOffer(ProductDetails product) {
        ProductDetails.OneTimePurchaseOfferDetails offer = product.getOneTimePurchaseOfferDetails();
        if (offer != null) return offer;
        List<ProductDetails.OneTimePurchaseOfferDetails> offers = product.getOneTimePurchaseOfferDetailsList();
        return offers != null && !offers.isEmpty() ? offers.get(0) : null;
    }

    private Purchase findPurchase(List<Purchase> purchases, String productId) {
        if (purchases == null) return null;
        for (Purchase purchase : purchases) {
            if (purchase.getProducts().contains(productId)) return purchase;
        }
        return null;
    }

    private List<String> readProductIds(PluginCall call) {
        JSArray array = call.getArray("productIds");
        List<String> productIds = new ArrayList<>();
        if (array != null) {
            for (int index = 0; index < array.length(); index++) {
                try {
                    String productId = array.getString(index).trim();
                    if (!productId.isEmpty() && !productIds.contains(productId)) productIds.add(productId);
                } catch (JSONException error) {
                    call.reject("productIds must contain only strings.", "PRODUCT_IDS_REQUIRED");
                    return null;
                }
            }
        }
        if (productIds.isEmpty()) {
            call.reject("productIds is required.", "PRODUCT_IDS_REQUIRED");
            return null;
        }
        return productIds;
    }

    private void rejectBillingCall(PluginCall call, BillingResult result, String fallbackMessage) {
        if (pendingPurchaseCall == call && !pendingPurchaseLaunched) clearPendingPurchase(call);
        String debugMessage = result.getDebugMessage();
        JSObject data = new JSObject();
        data.put("responseCode", result.getResponseCode());
        call.reject(
            debugMessage == null || debugMessage.trim().isEmpty() ? fallbackMessage : debugMessage,
            responseCodeName(result.getResponseCode()),
            data
        );
    }

    private void clearPendingPurchase(PluginCall call) {
        if (pendingPurchaseCall != call) return;
        pendingPurchaseCall = null;
        pendingPurchaseProductId = null;
        pendingPurchaseLaunched = false;
    }

    private boolean isOk(BillingResult result) {
        return result.getResponseCode() == BillingClient.BillingResponseCode.OK;
    }

    private boolean isFinishSuccess(BillingResult result) {
        int code = result.getResponseCode();
        return code == BillingClient.BillingResponseCode.OK || code == BillingClient.BillingResponseCode.ITEM_NOT_OWNED;
    }

    private boolean isCanonicalUuid(String value) {
        if (value == null || value.isEmpty()) return false;
        try {
            return UUID.fromString(value).toString().equalsIgnoreCase(value);
        } catch (IllegalArgumentException error) {
            return false;
        }
    }

    private String purchaseStateName(int state) {
        if (state == Purchase.PurchaseState.PURCHASED) return "purchased";
        if (state == Purchase.PurchaseState.PENDING) return "pending";
        return "unspecified";
    }

    private String responseCodeName(int code) {
        switch (code) {
            case BillingClient.BillingResponseCode.OK: return "OK";
            case BillingClient.BillingResponseCode.USER_CANCELED: return "USER_CANCELED";
            case BillingClient.BillingResponseCode.SERVICE_UNAVAILABLE: return "SERVICE_UNAVAILABLE";
            case BillingClient.BillingResponseCode.BILLING_UNAVAILABLE: return "BILLING_UNAVAILABLE";
            case BillingClient.BillingResponseCode.ITEM_UNAVAILABLE: return "ITEM_UNAVAILABLE";
            case BillingClient.BillingResponseCode.DEVELOPER_ERROR: return "DEVELOPER_ERROR";
            case BillingClient.BillingResponseCode.ERROR: return "ERROR";
            case BillingClient.BillingResponseCode.ITEM_ALREADY_OWNED: return "ITEM_ALREADY_OWNED";
            case BillingClient.BillingResponseCode.ITEM_NOT_OWNED: return "ITEM_NOT_OWNED";
            case BillingClient.BillingResponseCode.NETWORK_ERROR: return "NETWORK_ERROR";
            case BillingClient.BillingResponseCode.SERVICE_DISCONNECTED: return "SERVICE_DISCONNECTED";
            case BillingClient.BillingResponseCode.FEATURE_NOT_SUPPORTED: return "FEATURE_NOT_SUPPORTED";
            default: return String.format(Locale.ROOT, "BILLING_%d", code);
        }
    }

    private interface ReadyCallback {
        void onReady(BillingClient client);
    }

    private interface ProductDetailsCallback {
        void onResult(BillingResult result, List<ProductDetails> products);
    }

    private static final class ReadyRequest {
        final PluginCall call;
        final ReadyCallback callback;

        ReadyRequest(PluginCall call, ReadyCallback callback) {
            this.call = call;
            this.callback = callback;
        }
    }
}
