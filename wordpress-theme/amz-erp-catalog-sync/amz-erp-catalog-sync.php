<?php
/**
 * Plugin Name: AMZ ERP Catalog Sync
 * Description: Website catalog follows the live ERP. Products without a real photo stay hidden — old or new, same rule. ERP changes appear on the website.
 * Version: 1.1.0
 * Author: AMZ Prints
 *
 * Drop-in for the live Hostinger theme (Press Atelier 3.12.0).
 * Do not replace that theme with the older 2.3.x copy in this repo.
 *
 * Variations need two small edits in the live theme (6.1.6):
 * - inc/erp-api.php, amz_prints_erp_get_products(): each product also keeps
 *   'optionGroups' and 'optionBase' (the discount price, or the sale price without one).
 * - inc/commerce.php, amz_prints_erp_find_product(): ends with
 *   return apply_filters( 'amz_prints_erp_find_product', null, $product_id );
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'AMZ_ERP_LIVE_API', 'https://api.amzprints.com' );

/**
 * Live WordPress still calls the old Google Apps Script URL.
 * Send those requests to the live ERP catalog instead.
 */
function amz_erp_catalog_reroute_gas( $preempt, $args, $url ) {
	if ( false !== $preempt ) {
		return $preempt;
	}
	if ( ! is_string( $url ) || ( stripos( $url, 'script.google.com' ) === false && stripos( $url, 'script.googleusercontent.com' ) === false ) ) {
		return $preempt;
	}

	$query = wp_parse_url( $url, PHP_URL_QUERY );
	$qs    = array();
	if ( $query ) {
		parse_str( $query, $qs );
	}
	$path = isset( $qs['path'] ) ? $qs['path'] : '/public/products';
	$dest = add_query_arg( 'path', $path, AMZ_ERP_LIVE_API );
	if ( ! empty( $qs['_method'] ) ) {
		$dest = add_query_arg( '_method', $qs['_method'], $dest );
	}

	$method = strtoupper( (string) ( $args['method'] ?? 'GET' ) );
	if ( ! empty( $args['body'] ) && 'GET' === $method ) {
		$method = 'POST';
	}

	$out               = is_array( $args ) ? $args : array();
	$out['method']     = $method;
	$out['timeout']    = isset( $out['timeout'] ) ? $out['timeout'] : 30;
	$out['redirection'] = 3;
	if ( empty( $out['headers'] ) || ! is_array( $out['headers'] ) ) {
		$out['headers'] = array();
	}
	$out['headers']['Accept'] = 'application/json';

	return wp_remote_request( $dest, $out );
}
add_filter( 'pre_http_request', 'amz_erp_catalog_reroute_gas', 5, 3 );

/**
 * After the 3.12.0 theme paints shop-cards, hide anything the live ERP catalog rejects.
 */
function amz_erp_catalog_enqueue_sync() {
	// A stable version string (file mtime, not time()) lets browsers/CDN cache
	// this script across page views instead of re-downloading it on every
	// single request — it only changes when this plugin file is actually
	// updated.
	wp_enqueue_script(
		'amz-erp-catalog-sync',
		AMZ_ERP_LIVE_API . '?path=/public/catalog.js',
		array(),
		(string) filemtime( __FILE__ ),
		true
	);
}
add_action( 'wp_enqueue_scripts', 'amz_erp_catalog_enqueue_sync', 99 );

/**
 * A product with chosen variations, from an id such as "product~choice~choice".
 *
 * The cart keeps only an id and a quantity, so the choices travel inside the id. The price is
 * worked out here for the cart and again by the ERP when the order is placed, with the same rule:
 * a "full" choice replaces the price, every other choice is added to it.
 *
 * @param array    $product    Product row with optionGroups and optionBase.
 * @param string[] $choice_ids Chosen ids.
 * @return array|null Null when a choice is gone or a required one is missing.
 */
function amz_erp_product_with_choices( $product, $choice_ids ) {
	$groups     = isset( $product['optionGroups'] ) && is_array( $product['optionGroups'] ) ? $product['optionGroups'] : array();
	$choice_ids = array_values( array_unique( $choice_ids ) );
	$price      = (float) ( $product['optionBase'] ?? 0 );
	$extra      = 0;
	$names      = array();
	foreach ( $groups as $group ) {
		$picked = 0;
		foreach ( (array) ( $group['choices'] ?? array() ) as $choice ) {
			if ( ! in_array( (string) $choice['id'], $choice_ids, true ) ) {
				continue;
			}
			++$picked;
			$names[] = (string) $choice['name'];
			$amount  = (float) $choice['price'];
			if ( empty( $group['full'] ) ) {
				$extra += $amount;
			} elseif ( $amount > 0 ) {
				$price = $amount;
			}
			if ( ! empty( $choice['image'] ) ) {
				$product['image'] = (string) $choice['image'];
			}
		}
		if ( ( ! empty( $group['required'] ) && ! $picked ) || ( 'check' !== ( $group['type'] ?? '' ) && $picked > 1 ) ) {
			return null;
		}
	}
	if ( ! $names || count( $names ) !== count( $choice_ids ) ) {
		return null;
	}
	$product['id']        = $product['id'] . '~' . implode( '~', $choice_ids );
	$product['name']      = $product['name'] . ' — ' . implode( ', ', $names );
	$product['basePrice'] = round( $price + $extra, 2 );
	return $product;
}

/**
 * Lets the theme's cart, checkout and product page find a product with chosen variations.
 */
function amz_erp_find_product_with_choices( $found, $product_id ) {
	$ids = array_values( array_filter( explode( '~', (string) $product_id ), 'strlen' ) );
	if ( $found || count( $ids ) < 2 || ! function_exists( 'amz_prints_erp_get_products' ) ) {
		return $found;
	}
	$base_id = array_shift( $ids );
	// The second look asks the ERP again, in case the variation is newer than the saved list.
	foreach ( array( false, true ) as $refresh ) {
		if ( $refresh ) {
			if ( get_transient( 'amz_erp_options_refreshed' ) ) {
				break;
			}
			set_transient( 'amz_erp_options_refreshed', 1, MINUTE_IN_SECONDS );
		}
		foreach ( amz_prints_erp_get_products( $refresh ) as $product ) {
			if ( (string) ( $product['id'] ?? '' ) !== $base_id ) {
				continue;
			}
			$found = amz_erp_product_with_choices( $product, $ids );
			if ( $found ) {
				return $found;
			}
		}
	}
	return null;
}
add_filter( 'amz_prints_erp_find_product', 'amz_erp_find_product_with_choices', 10, 2 );
