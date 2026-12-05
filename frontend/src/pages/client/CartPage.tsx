import { useEffect } from "react";
import { Link, useNavigate } from "react-router";
import { useCartStore } from "@/stores/useCartStore";
import { usePromotionStore } from "@/stores/usePromotionStore";
import CheckoutPromotions from "@/components/client/CheckoutPromotions";
import { toast } from "sonner";
import { Trash2, Minus, Plus, PlusCircle, ShoppingCart } from "lucide-react";

const CartPage = () => {
  const navigate = useNavigate();
  const { cart, loading, getCart, updateQuantity, removeFromCart } =
    useCartStore();
  const { discountResult, loading: promotionLoading } = usePromotionStore();

  const cartLength = cart?.items.reduce(
    (tong, item) => tong + item.quantity,
    0,
  );

  const calculateSubtotal = () => {
    if (!cart?.items) return 0;
    return cart.items.reduce((sum, item) => {
      return sum + item.price * item.quantity;
    }, 0);
  };

  const subtotal = calculateSubtotal();
  const shippingFee = subtotal > 0 ? 30000 : 0;
  const discount =
    discountResult?.orderValue === subtotal ? discountResult.discountAmount : 0;
  const total = Math.max(0, subtotal + shippingFee - discount);

  useEffect(() => {
    getCart();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, [getCart, navigate]);

  const handleUpdateQuantity = async (
    productId: string,
    newQuantity: number,
  ) => {
    if (newQuantity < 1) return;
    try {
      await updateQuantity(productId, newQuantity);
    } catch {
      toast.error("Lỗi khi cập nhật số lượng");
    }
  };

  const handleRemove = async (productId: string) => {
    try {
      await removeFromCart(productId);
      toast.success("Đã xóa sản phẩm khỏi giỏ hàng");
    } catch {
      toast.error("Lỗi khi xóa sản phẩm");
    }
  };

  if (loading && (!cart || cart.items.length === 0)) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-8 animate-pulse space-y-6">
        <div className="h-8 bg-gray-200 rounded w-1/4" />
        <div className="grid lg:grid-cols-3 gap-8">
          <div className="lg:col-span-2 space-y-4">
            <div className="h-32 bg-gray-200 rounded-xl" />
            <div className="h-32 bg-gray-200 rounded-xl" />
          </div>
          <div className="h-64 bg-gray-200 rounded-xl" />
        </div>
      </div>
    );
  }

  if (!cart?.items || cart.items.length === 0) {
    return (
      <div className="max-w-7xl mx-auto px-4 py-20 text-center">
        <div className="w-24 h-24 bg-red-50 rounded-full flex items-center justify-center mx-auto mb-6 text-[#b51c00]">
          <ShoppingCart className="w-12 h-12" />
        </div>
        <h2 className="text-2xl font-bold text-gray-900 mb-2">
          Giỏ hàng của bạn đang trống
        </h2>
        <p className="text-gray-500 mb-8">
          Hãy thêm món ăn ngon vào giỏ hàng ngay nhé!
        </p>
        <button
          onClick={() => navigate("/products")}
          className="bg-[#b51c00] text-white px-8 py-3 rounded-xl font-bold hover:bg-[#8e1400] transition shadow-md shadow-red-100 cursor-pointer"
        >
          Tiếp tục chọn món
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 md:px-8 py-8">
      <div className="flex items-center gap-3 mb-8">
        <h1 className="text-3xl font-extrabold text-gray-900 tracking-tight">
          Giỏ hàng
        </h1>
        <span className="bg-[#b51c00] text-white px-3 py-1 rounded-full text-sm font-bold shadow-sm">
          {cartLength} món
        </span>
      </div>

      <div className="grid lg:grid-cols-3 gap-8">
        {/* Danh sách sản phẩm */}
        <div className="lg:col-span-2 space-y-4">
          {cart.items.map((item) => (
            <div
              key={item.productId._id}
              className="bg-white border border-gray-100 rounded-xl p-4 flex gap-4 shadow-sm"
            >
              <img
                src={item.productId.images[0] || "/placeholder.png"}
                alt={item.productId.name}
                className="w-24 h-24 object-cover rounded-lg bg-gray-50 shrink-0"
              />
              <div className="flex-1 min-w-0">
                <div className="flex justify-between items-start gap-2">
                  <h3 className="font-bold text-gray-900 text-sm md:text-base line-clamp-2">
                    {item.productId.name}
                  </h3>
                  <button
                    onClick={() => handleRemove(item.productId._id)}
                    className="text-gray-400 hover:text-red-600 transition cursor-pointer"
                  >
                    <Trash2 className="w-5 h-5" />
                  </button>
                </div>

                {/* Giá với Flash Sale badge */}
                <div className="mt-1">
                  {item.price < item.productId.price ? (
                    <div className="flex items-center gap-2">
                      <span className="text-[#b51c00] font-bold">
                        {item.price.toLocaleString("vi-VN")}đ
                      </span>
                      <span className="text-xs text-gray-400 line-through">
                        {item.productId.price.toLocaleString("vi-VN")}đ
                      </span>
                      <span className="text-[10px] bg-[#b51c00] text-white px-1.5 py-0.5 rounded font-bold">
                        SALE
                      </span>
                    </div>
                  ) : (
                    <p className="text-[#b51c00] font-bold">
                      {item.price.toLocaleString("vi-VN")}đ
                    </p>
                  )}
                </div>

                <div className="flex items-center justify-between mt-3">
                  <div className="flex items-center bg-gray-50 rounded-lg border border-gray-200">
                    <button
                      onClick={() =>
                        handleUpdateQuantity(
                          item.productId._id,
                          item.quantity - 1,
                        )
                      }
                      disabled={item.quantity <= 1}
                      className="p-1.5 hover:text-[#b51c00] disabled:opacity-30 cursor-pointer"
                    >
                      <Minus className="w-[18px] h-[18px]" />
                    </button>
                    <span className="w-10 text-center font-bold text-sm">
                      {item.quantity}
                    </span>
                    <button
                      onClick={() =>
                        handleUpdateQuantity(
                          item.productId._id,
                          item.quantity + 1,
                        )
                      }
                      disabled={item.quantity >= item.productId.stock}
                      className="p-1.5 hover:text-[#b51c00] disabled:opacity-30 cursor-pointer"
                    >
                      <Plus className="w-[18px] h-[18px]" />
                    </button>
                  </div>
                  <span className="font-bold text-gray-900">
                    {(item.price * item.quantity).toLocaleString("vi-VN")}đ
                  </span>
                </div>
              </div>
            </div>
          ))}

          <Link
            to="/products"
            className="inline-flex items-center gap-2 text-[#b51c00] font-bold hover:text-[#8e1400] transition-colors mt-4 px-2"
          >
            <PlusCircle className="w-5 h-5" />
            Chọn thêm món khác
          </Link>
        </div>

        {/* Order Summary */}
        <div className="lg:col-span-1">
          <div className="bg-white border border-gray-100 rounded-xl p-6 shadow-sm sticky top-24">
            <h2 className="text-lg font-bold text-gray-900 mb-6 pb-2 border-b border-gray-50">
              Chi tiết đơn hàng
            </h2>

            <div className="space-y-4 mb-6">
              <div className="flex justify-between text-gray-600 text-sm">
                <span>Tạm tính</span>
                <span className="font-semibold">
                  {subtotal.toLocaleString("vi-VN")}đ
                </span>
              </div>
              <div className="flex justify-between text-gray-600 text-sm">
                <span>Phí vận chuyển</span>
                <span className="font-semibold">
                  {shippingFee.toLocaleString("vi-VN")}đ
                </span>
              </div>

              {discount > 0 && (
                <div className="flex justify-between text-green-600 text-sm">
                  <span>Khuyến mãi</span>
                  <span className="font-semibold">
                    - {discount.toLocaleString("vi-VN")}đ
                  </span>
                </div>
              )}

              <div className="pt-4 border-t border-gray-50 flex justify-between items-center">
                <span className="text-gray-900 font-bold">Tổng cộng</span>
                <span className="text-xl font-bold text-[#b51c00]">
                  {total.toLocaleString("vi-VN")}đ
                </span>
              </div>
            </div>

            <CheckoutPromotions subtotal={subtotal} />

            <button
              onClick={() => navigate("/checkout")}
              disabled={promotionLoading}
              className="w-full bg-[#b51c00] text-white py-3.5 rounded-xl font-bold hover:bg-[#8e1400] transition shadow-md shadow-red-100 active:scale-[0.98] cursor-pointer"
            >
              Tiến hành thanh toán
            </button>

            <p className="text-[11px] text-gray-400 text-center mt-4 italic">
              * Giá đã bao gồm thuế VAT
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};

export default CartPage;
