package com.courseconnect.researchboard.listing;

import java.util.List;
import java.util.concurrent.Callable;
import java.util.concurrent.CompletableFuture;
import java.util.concurrent.CyclicBarrier;
import java.util.concurrent.TimeUnit;

import org.springframework.test.web.servlet.ResultActions;

import jakarta.servlet.ServletException;

/** Sends two requests that start together, as when two people press Save at the same moment. */
final class AtTheSameTime {

	private AtTheSameTime() {
	}

	/** The two status codes, in order. An error the API doesn't handle counts as a 500, as it would for a user. */
	static List<Integer> send(Callable<ResultActions> first, Callable<ResultActions> second) throws Exception {
		CyclicBarrier start = new CyclicBarrier(2);
		CompletableFuture<Integer> one = CompletableFuture.supplyAsync(() -> status(start, first));
		CompletableFuture<Integer> two = CompletableFuture.supplyAsync(() -> status(start, second));
		return List.of(one.get(60, TimeUnit.SECONDS), two.get(60, TimeUnit.SECONDS));
	}

	private static int status(CyclicBarrier start, Callable<ResultActions> request) {
		try {
			start.await(30, TimeUnit.SECONDS);
			return request.call().andReturn().getResponse().getStatus();
		}
		catch (ServletException ex) {
			System.out.println("Unhandled error: " + ex.getMessage());
			return 500;
		}
		catch (Exception ex) {
			throw new IllegalStateException(ex);
		}
	}
}
